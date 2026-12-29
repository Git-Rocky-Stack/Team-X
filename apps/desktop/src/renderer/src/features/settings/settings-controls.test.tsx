/**
 * Every plain control saves its own setting, and only that one.
 *
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { fireEvent, screen, waitFor } from '@testing-library/react';
import { type ComponentType, type ReactElement, createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AgenticSection } from './agentic-section.js';
import { EnhancedAiSection } from './enhanced-ai-section.js';
import { PlannerSection } from './planner-section.js';
import { RagSection } from './rag-section.js';
import { renderWithBridge } from './test-kit.js';

import { useAppStore } from '@/store/app-store.js';

const save = vi.fn();
let ragConfig: Record<string, unknown>;
let providersOn: boolean;
const rag = { stats: vi.fn(), rebuildAll: vi.fn(), deleteForCompany: vi.fn() };

beforeEach(() => {
  save.mockReset().mockResolvedValue(undefined);
  ragConfig = {
    ragEnabled: true,
    embeddingProvider: 'auto',
    embeddingModel: 'auto',
    embeddingDimension: 1536,
    ragTopK: 5,
    ragThreshold: 0.7,
    ragMaxTokens: 2000,
  };
  providersOn = true;
  rag.stats.mockReset().mockResolvedValue({
    enabled: true,
    embeddingCount: 42,
    lastIndexedAt: null,
    problem: null,
  });
  rag.rebuildAll.mockReset().mockResolvedValue({ scheduled: 3, failed: 0, failureReason: null });
  rag.deleteForCompany.mockReset().mockResolvedValue({ deleted: 42 });
  useAppStore.setState({ companyId: 'co-1' });
});

function renderSection(section: ReactElement) {
  return renderWithBridge(section, {
    settings: {
      getAgentic: async () => ({ maxSteps: 8, maxTokens: 8000, timeoutMs: 120_000 }),
      setAgentic: save,
      getPlanner: async () => ({
        approvalLevel: 'management',
        maxTickets: 10,
        maxDepth: 2,
        escalationThreshold: 3,
      }),
      setPlanner: save,
      getRagConfig: async () => ragConfig,
      setRagConfig: save,
      getEnhancedAiConfig: async () => ({
        llmProvider: 'auto',
        llmModel: 'auto',
        queryExpansionEnabled: false,
        semanticChunkingEnabled: false,
        longTermMemoryEnabled: false,
        knowledgeGraphEnabled: false,
      }),
      setEnhancedAiConfig: save,
    },
    providers: {
      list: async () => [
        {
          id: 'openai',
          kind: 'openai',
          name: 'OpenAI',
          enabled: providersOn,
          privacyTier: 'proprietary-cloud',
        },
      ],
    },
    rag,
  });
}

async function control(id: string): Promise<HTMLElement> {
  return waitFor(() => {
    const found = document.getElementById(id);
    if (!found) throw new Error(`no control #${id}`);
    return found;
  });
}

const FIELDS: [id: string, Section: ComponentType, value: string, saved: object][] = [
  ['agentic-max-steps', AgenticSection, '9', { maxSteps: 9 }],
  ['agentic-max-tokens', AgenticSection, '9000', { maxTokens: 9000 }],
  ['agentic-timeout', AgenticSection, '60', { timeoutMs: 60_000 }],
  ['planner-approval-level', PlannerSection, 'lead', { approvalLevel: 'lead' }],
  ['planner-max-tickets', PlannerSection, '12', { maxTickets: 12 }],
  ['planner-max-depth', PlannerSection, '3', { maxDepth: 3 }],
  ['planner-escalation-threshold', PlannerSection, '4', { escalationThreshold: 4 }],
  ['rag-embedding-provider', RagSection, 'openai', { embeddingProvider: 'openai' }],
  ['rag-embedding-model', RagSection, 'my-embedder', { embeddingModel: 'my-embedder' }],
  ['rag-embedding-dimension', RagSection, '768', { embeddingDimension: 768 }],
  ['rag-top-k', RagSection, '7', { ragTopK: 7 }],
  ['rag-threshold', RagSection, '0.8', { ragThreshold: 0.8 }],
  ['rag-max-tokens', RagSection, '1000', { ragMaxTokens: 1000 }],
  ['ai-llm-provider', EnhancedAiSection, 'openai', { llmProvider: 'openai' }],
  ['ai-llm-model', EnhancedAiSection, 'gpt-test', { llmModel: 'gpt-test' }],
];

describe('fields, lists and faders', () => {
  it.each(FIELDS)('#%s saves its own setting', async (id, Section, value, payload) => {
    renderSection(createElement(Section));
    const field = await control(id);
    await waitFor(() => {
      if (field instanceof HTMLSelectElement) expect(field.options.length).toBeGreaterThan(1);
    });
    fireEvent.change(field, { target: { value } });
    // A list saves as it changes; a field or fader saves when it is left.
    if (!(field instanceof HTMLSelectElement)) fireEvent.blur(field);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0]).toEqual(payload);
    expect(await screen.findByText('Saved')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(/ saved$/);
  });
});

describe('switches', () => {
  it.each([
    ['rag-enabled-toggle', RagSection, { ragEnabled: false }],
    ['ai-query-expansion', EnhancedAiSection, { queryExpansionEnabled: true }],
    ['ai-semantic-chunking', EnhancedAiSection, { semanticChunkingEnabled: true }],
    ['ai-long-term-memory', EnhancedAiSection, { longTermMemoryEnabled: true }],
    ['ai-knowledge-graph', EnhancedAiSection, { knowledgeGraphEnabled: true }],
  ])('#%s saves its own setting', async (id, Section, payload) => {
    renderSection(createElement(Section));
    fireEvent.click(await control(id));
    await waitFor(() => expect(save.mock.calls[0]?.[0]).toEqual(payload));
  });
});

describe('Enhanced AI', () => {
  it.each([
    ['provider', { embeddingProvider: 'auto', embeddingModel: 'nomic-embed-text' }],
    ['model', { embeddingProvider: 'ollama-local', embeddingModel: 'auto' }],
  ])('says that nothing runs while retrieval has no %s', async (_, chosen) => {
    ragConfig = { ...ragConfig, ragEnabled: true, ...chosen };
    renderSection(<EnhancedAiSection />);
    expect(await screen.findByText(/nothing here runs until retrieval has/i)).toBeVisible();
  });

  it('says nothing of the kind once retrieval has both', async () => {
    ragConfig = {
      ...ragConfig,
      ragEnabled: true,
      embeddingProvider: 'ollama-local',
      embeddingModel: 'nomic-embed-text',
    };
    renderSection(<EnhancedAiSection />);
    expect(await screen.findByLabelText('Query expansion')).toBeVisible();
    expect(screen.queryByText(/nothing here runs/i)).toBeNull();
  });

  it('says why nothing runs while retrieval is off, or no provider is on', async () => {
    ragConfig = { ...ragConfig, ragEnabled: false };
    const { unmount } = renderSection(<EnhancedAiSection />);
    expect(await screen.findByText(/nothing here runs while retrieval is off/i)).toBeVisible();
    unmount();
    providersOn = false;
    renderSection(<EnhancedAiSection />);
    expect(await screen.findByText(/until a provider is switched on/i)).toBeVisible();
  });

  // No provider adapter takes a temperature or a token cap, nothing reachable
  // reads the next two, and no screen shows a recorded trace.
  it('offers no control that nothing in the app applies', async () => {
    renderSection(<EnhancedAiSection />);
    await control('ai-llm-provider');
    expect(
      screen.queryByText(/temperature|max tokens|planning|streaming|trac(ing|ed)/i),
    ).toBeNull();
  });
});

describe('the search index', () => {
  const rebuild = async () => {
    renderSection(<RagSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rebuild' }));
    await waitFor(() => expect(rag.rebuildAll).toHaveBeenCalledExactlyOnceWith('co-1'));
  };

  it('rebuilds at the first press, because nothing is lost, and says what it did', async () => {
    await rebuild();
    expect(await screen.findByText('3 sources indexed again.')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says which part of a rebuild failed, and why', async () => {
    rag.rebuildAll.mockResolvedValue({
      scheduled: 3,
      failed: 1,
      failureReason: 'The embedding provider did not answer.',
    });
    await rebuild();
    expect(await screen.findByText('3 sources indexed again.')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(
      '1 source could not be read again and keeps its old passages. The embedding provider did not answer.',
    );
  });

  it('says when there was nothing to index', async () => {
    rag.rebuildAll.mockResolvedValue({ scheduled: 0, failed: 0, failureReason: null });
    await rebuild();
    expect(await screen.findByText('There is nothing to index yet.')).toBeVisible();
  });

  it('says why the index was not rebuilt', async () => {
    rag.rebuildAll.mockRejectedValue(new Error('No embedding provider is allowed.'));
    await rebuild();
    expect(await screen.findByRole('alert')).toHaveTextContent(/no embedding provider is allowed/i);
  });

  it.each([
    ['since the start', false],
    ['since a moment ago', true],
  ])(
    'is off, and says why, when the chosen provider cannot be used %s',
    async (_since, enabled) => {
      const problem = 'OpenAI is switched off, so nothing is looked up. Then restart Team-X.';
      rag.stats.mockResolvedValue({ enabled, embeddingCount: 42, lastIndexedAt: null, problem });
      renderSection(<RagSection />);
      expect(await screen.findByRole('alert')).toHaveTextContent(problem);
      expect(screen.getByText('Off')).toBeVisible();
      expect(screen.queryByText('Running')).toBeNull();
    },
  );

  it('says beside Rebuild, and where the provider is chosen, what a time without one leaves out', async () => {
    renderSection(<RagSection />);
    expect(
      await screen.findByText(/also what was written while the provider was off/),
    ).toBeVisible();
    expect(await screen.findByText(/Press Rebuild below once you use one again/)).toBeVisible();
  });

  it('deletes only after a second press, and reports what it did', async () => {
    renderSection(<RagSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(rag.deleteForCompany).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete the index' }));
    expect(await screen.findByText('42 passages deleted.')).toBeVisible();
    expect(rag.deleteForCompany).toHaveBeenCalledWith('co-1');
  });
});
