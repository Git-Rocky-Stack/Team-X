/** Enhanced AI over the real stores: a migrated database and a real RAG service. */

import { createRagService } from '@team-x/intelligence';
import type { EmbeddingSourceType } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCompaniesRepo } from '../db/repos/companies.js';
import { createEmbeddingsRepo } from '../db/repos/embeddings.js';
import {
  createEnhancedAiKnowledgeRepo,
  createEnhancedAiMemoryRepo,
} from '../db/repos/enhanced-ai-memory.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import {
  type EnhancedAiFeatureFlags,
  type EnhancedAiServiceOptions,
  createEnhancedAiService,
} from './enhanced-ai.js';

const DIMENSION = 16;
const PASSAGE = 'The release is blocked because the signing certificate expired last Friday.';
const FACT = 'The signing certificate expired on Friday';
const FACTS_REPLY = JSON.stringify([
  { fact: FACT, type: 'status', confidence: 0.9, entities: ['signing certificate'] },
]);
const ALL_ON: EnhancedAiFeatureFlags = {
  queryExpansionEnabled: true,
  longTermMemoryEnabled: true,
  knowledgeGraphEnabled: true,
};

/** Texts that share words get similar vectors; no model involved. */
async function embedText(texts: string[]): Promise<number[][]> {
  return texts.map((text) => {
    const vector = new Array<number>(DIMENSION).fill(0);
    for (const word of text.toLowerCase().split(/\W+/).filter(Boolean)) {
      let hash = 0;
      for (let i = 0; i < word.length; i++) hash = (hash * 31 + word.charCodeAt(i)) | 0;
      const slot = Math.abs(hash) % DIMENSION;
      vector[slot] = (vector[slot] ?? 0) + 1;
    }
    const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
    return vector.map((v) => v / norm);
  });
}

let ctx: TestDbHandle;
let companyA: string;
let companyB: string;

beforeEach(async () => {
  ctx = await makeTestDb();
  const companies = createCompaniesRepo(ctx.db);
  companyA = companies.create({ name: 'A', slug: 'a' });
  companyB = companies.create({ name: 'B', slug: 'b' });
});

afterEach(() => {
  ctx.close();
});

/** A new service over the same database, as after a restart. */
function launch(overrides: Partial<EnhancedAiServiceOptions> = {}) {
  const embeddings = createEmbeddingsRepo(ctx.db);
  const rag = createRagService({
    embedText,
    dimension: DIMENSION,
    repo: {
      upsert: (input) => embeddings.upsert(input),
      deleteBySource: (id) => embeddings.deleteBySource(id),
      listByCompany: (id) =>
        embeddings
          .listByCompany(id)
          .map((row) => ({ ...row, sourceType: row.sourceType as EmbeddingSourceType })),
    },
  });
  const calls: Array<{ prompt: string; companyId: string }> = [];
  const service = createEnhancedAiService({
    rag,
    memoryRepo: createEnhancedAiMemoryRepo(ctx.db),
    knowledgeRepo: createEnhancedAiKnowledgeRepo(ctx.db),
    complete: async (prompt, { companyId }) => {
      calls.push({ prompt, companyId });
      return prompt.includes('Extract key facts') ? FACTS_REPLY : 'No idea.';
    },
    features: () => ALL_ON,
    ...overrides,
  });
  const index = (companyId: string, sourceId = 'msg-1') =>
    rag.indexSource({ companyId, sourceType: 'message', sourceId, content: PASSAGE });
  return { service, calls, index };
}

describe('retrieveContext', () => {
  it('returns passages, and asks no model for an answer', async () => {
    const { service, calls, index } = launch({
      features: () => ({ ...ALL_ON, queryExpansionEnabled: false }),
    });
    await index(companyA);

    const { passages } = await service.retrieveContext('why is the release blocked?', {
      companyId: companyA,
    });

    expect(passages).toEqual([
      {
        sourceType: 'message',
        sourceId: 'msg-1',
        content: PASSAGE,
        similarity: expect.any(Number),
      },
    ]);
    expect(calls).toEqual([]);
  });

  it('finds what was indexed after the last question', async () => {
    const { service, index } = launch();
    const ask = async () => {
      const found = await service.retrieveContext('why is the release blocked?', {
        companyId: companyA,
      });
      return found.passages.map((p) => p.sourceId);
    };

    expect(await ask()).toEqual([]);
    await index(companyA, 'msg-9');
    expect(await ask()).toEqual(['msg-9']);
  });

  it('includes remembered facts and the terms they name', async () => {
    const { service } = launch();
    await service.extractAndStoreFacts('The cert expired.', { sourceId: 't', companyId: companyA });

    const { facts, related } = await service.retrieveContext(
      'is the signing certificate still valid?',
      { companyId: companyA },
    );

    expect(facts).toEqual([{ fact: FACT, type: 'status', confidence: 0.9 }]);
    expect(related).toContainEqual({ entity: 'signing certificate', relation: 'related' });
  });

  it('remembers across a restart', async () => {
    await launch().service.extractAndStoreFacts('The cert expired.', {
      sourceId: 't',
      companyId: companyA,
    });

    const { facts, related } = await launch().service.retrieveContext(
      'when did the signing certificate expire?',
      { companyId: companyA },
    );

    expect(facts.map((f) => f.fact)).toEqual([FACT]);
    expect(related.map((r) => r.entity)).toContain('signing certificate');
  });

  it('never shows one company what another knows', async () => {
    const { service, index } = launch();
    await index(companyA);
    await service.extractAndStoreFacts('The cert expired.', { sourceId: 't', companyId: companyA });

    expect(
      await service.retrieveContext('why did the signing certificate expire?', {
        companyId: companyB,
      }),
    ).toEqual({ passages: [], facts: [], related: [] });
  });
});

describe('switches', () => {
  it('leave out facts and entities from the next question on', async () => {
    let flags = ALL_ON;
    const { service } = launch({ features: () => flags });
    await service.extractAndStoreFacts('The cert expired.', { sourceId: 't', companyId: companyA });

    flags = { ...ALL_ON, longTermMemoryEnabled: false, knowledgeGraphEnabled: false };
    const context = await service.retrieveContext('is the signing certificate valid?', {
      companyId: companyA,
    });

    expect(context.facts).toEqual([]);
    expect(context.related).toEqual([]);
  });

  it('turn query expansion on and off without a restart', async () => {
    let flags = { ...ALL_ON, queryExpansionEnabled: false };
    const { service, calls } = launch({ features: () => flags });
    const ask = () => service.retrieveContext('what stops shipping?', { companyId: companyA });

    await ask();
    expect(calls).toEqual([]);

    flags = ALL_ON;
    await ask();
    expect(calls.map((c) => c.prompt)).toEqual([expect.stringContaining('hypothetical document')]);
  });

  it('keep the model out of a conversation while long-term memory is off', async () => {
    const { service, calls } = launch({
      features: () => ({ ...ALL_ON, longTermMemoryEnabled: false }),
    });

    expect(
      await service.extractAndStoreFacts('The cert expired.', {
        sourceId: 't',
        companyId: companyA,
      }),
    ).toBe(0);
    expect(calls).toEqual([]);
  });
});

describe('company scope', () => {
  it('refuses a call without a company', async () => {
    const { service } = launch();

    // @ts-expect-error: the runtime guard behind the type.
    await expect(service.retrieveContext('anything', {})).rejects.toThrow(/companyId is required/);
    await expect(
      // @ts-expect-error: the runtime guard behind the type.
      service.extractAndStoreFacts('text', { sourceId: 's' }),
    ).rejects.toThrow(/companyId is required/);
  });

  it('makes every model call for the company that asked, also when calls overlap', async () => {
    const seen: string[] = [];
    const { service } = launch({
      complete: async (prompt, { companyId }) => {
        const extracting = prompt.includes('Extract key facts');
        await new Promise((resolve) => setTimeout(resolve, companyId === companyA ? 5 : 0));
        seen.push(`${companyId} ${extracting ? 'facts' : 'expansion'}`);
        return extracting ? FACTS_REPLY : 'No idea.';
      },
    });

    await Promise.all([
      service.extractAndStoreFacts('a', { companyId: companyA, sourceId: 't-a' }),
      service.retrieveContext('what stops shipping?', { companyId: companyB }),
    ]);

    expect(seen.sort()).toEqual([`${companyA} facts`, `${companyB} expansion`].sort());
  });
});
