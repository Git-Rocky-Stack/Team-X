import { describe, expect, it } from 'vitest';

import { type RagService, createRagService } from '../rag/service.js';
import {
  EMBEDDING_DIMENSION,
  createInMemoryGraphRepo,
  createInMemoryMemoryRepo,
  createInMemoryRagRepo,
  embedByWords,
} from '../testing/in-memory-repos.js';

import {
  type CompanyKnowledgeOptions,
  type RetrieveOptions,
  createCompanyKnowledgeService,
} from './company-knowledge.js';

const PASSAGE = 'The release is blocked because the signing certificate expired last Friday.';

/** The kind of reply models give when asked for JSON. */
const FENCED_FACTS = [
  'Here are the facts:',
  '```json',
  JSON.stringify([
    {
      fact: 'The signing certificate expires on Friday',
      type: 'status',
      confidence: 0.95,
      entities: ['signing certificate', 7],
    },
    {
      fact: 'Dana owns the billing migration',
      type: 'ownership',
      confidence: 0.7,
      entities: ['Dana', 'billing migration'],
      companyId: 'co-2',
    },
    { fact: 'The office may move', type: 'status', confidence: 0.69 },
    { type: 'status', confidence: 0.99 },
    'not an object',
  ]),
  '```',
].join('\n');

const OPTIONS: RetrieveOptions = {
  topK: 5,
  threshold: 0,
  expandQuery: false,
  includeFacts: true,
  includeRelated: true,
};

function setUp(overrides: Partial<CompanyKnowledgeOptions> = {}) {
  const prompts: string[] = [];
  const rag = createRagService({
    embedText: embedByWords,
    dimension: EMBEDDING_DIMENSION,
    repo: createInMemoryRagRepo(),
  });
  const memoryRepo = createInMemoryMemoryRepo();
  const knowledgeRepo = createInMemoryGraphRepo();
  const service = createCompanyKnowledgeService({
    rag,
    memoryRepo,
    knowledgeRepo,
    complete: async (prompt) => {
      prompts.push(prompt);
      return FENCED_FACTS;
    },
    ...overrides,
  });
  return { service, rag, memoryRepo, knowledgeRepo, prompts };
}

const indexPassage = (rag: RagService) =>
  rag.indexSource({
    companyId: 'co-1',
    sourceType: 'message',
    sourceId: 'msg-1',
    content: PASSAGE,
  });

describe('extractFacts', () => {
  it('reads a fenced reply, and drops what is not a fact or not sure enough', async () => {
    const { service } = setUp();

    const facts = await service.extractFacts('co-1', 'thread-1', 'conversation text');

    expect(facts).toEqual([
      expect.objectContaining({
        fact: 'The signing certificate expires on Friday',
        type: 'status',
        confidence: 0.95,
        entities: ['signing certificate'],
      }),
      expect.objectContaining({
        companyId: 'co-1',
        sourceId: 'thread-1',
        fact: 'Dana owns the billing migration',
        type: 'custom',
        entities: ['Dana', 'billing migration'],
      }),
    ]);
  });

  it('stores the facts and what they name', async () => {
    const { service, memoryRepo, knowledgeRepo } = setUp();

    const facts = await service.extractFacts('co-1', 'thread-1', 'conversation text');

    expect(memoryRepo.listFactsByCompany('co-1')).toEqual(facts);
    expect(knowledgeRepo.getNodesByCompany('co-1').map((n) => n.label)).toEqual(
      expect.arrayContaining(['Dana', 'billing migration']),
    );
  });

  it('fails when the reply holds no JSON', async () => {
    const { service } = setUp({ complete: async () => 'I found nothing.' });

    await expect(service.extractFacts('co-1', 'thread-1', 'text')).rejects.toThrow(
      /did not contain valid JSON/,
    );
  });
});

describe('retrieve', () => {
  it('returns passages without calling the model', async () => {
    const { service, rag, prompts } = setUp();
    await indexPassage(rag);

    const { passages } = await service.retrieve('co-1', 'why is the release blocked?', OPTIONS);

    expect(passages.map((p) => p.sourceId)).toEqual(['msg-1']);
    expect(prompts).toEqual([]);
  });

  it('returns only the facts that bear on the question', async () => {
    const { service } = setUp();
    await service.extractFacts('co-1', 'thread-1', 'conversation text');

    const { facts } = await service.retrieve(
      'co-1',
      'when does the signing certificate expire?',
      OPTIONS,
    );

    expect(facts.map((f) => f.fact)).toEqual(['The signing certificate expires on Friday']);
  });

  it('returns what the graph links to the question', async () => {
    const { service } = setUp();
    await service.extractFacts('co-1', 'thread-1', 'conversation text');

    const { related } = await service.retrieve('co-1', 'Is Dana (or C++?) blocked?', OPTIONS);

    expect(related).toEqual(expect.arrayContaining(['Dana', 'billing migration']));
  });

  it('leaves out facts and entities when asked to', async () => {
    const { service } = setUp();
    await service.extractFacts('co-1', 'thread-1', 'conversation text');

    const found = await service.retrieve('co-1', 'What is Dana working on?', {
      ...OPTIONS,
      includeFacts: false,
      includeRelated: false,
    });

    expect(found.facts).toEqual([]);
    expect(found.related).toEqual([]);
  });

  it('finds a passage that only another wording matches', async () => {
    // At 0.9 only the drafted passage, which repeats the stored one, is close enough.
    const options = { ...OPTIONS, threshold: 0.9 };
    const { service, rag } = setUp({ complete: async () => PASSAGE });
    await indexPassage(rag);
    const search = async (expandQuery: boolean) =>
      (await service.retrieve('co-1', 'what stops shipping?', { ...options, expandQuery }))
        .passages;

    expect(await search(false)).toEqual([]);
    expect((await search(true)).map((p) => p.sourceId)).toEqual(['msg-1']);
  });

  it('searches at most four wordings and returns each passage once, by its best match', async () => {
    const hit = (sourceId: string, similarity: number) => ({
      sourceType: 'message' as const,
      sourceId,
      chunkIndex: 0,
      contentText: sourceId,
      similarity,
    });
    const queries: string[] = [];
    const { service } = setUp({
      rag: {
        retrieve: async ({ query }) => {
          queries.push(query);
          if (query === 'what stops shipping') return [hit('asked', 0.5), hit('both', 0.4)];
          return [hit('both', 0.9), hit('drafted', 0.95)];
        },
      },
      complete: async () =>
        [1, 2, 3].map((n) => `A drafted passage with number ${n}.`).join('\n\n'),
    });

    const { passages } = await service.retrieve('co-1', 'what stops shipping', {
      ...OPTIONS,
      topK: 3,
      expandQuery: true,
    });

    expect(queries).toHaveLength(4);
    // "What is ...?" counts 0.7: drafted 0.665, both 0.63, against 0.5 for the question itself.
    expect(passages.map((p) => [p.sourceId, p.similarity])).toEqual([
      ['drafted', 0.95],
      ['both', 0.9],
      ['asked', 0.5],
    ]);
  });
});
