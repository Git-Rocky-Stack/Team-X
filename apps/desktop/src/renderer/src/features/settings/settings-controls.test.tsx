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
  });
  rag.rebuildAll.mockReset().mockResolvedValue({ scheduled: 3 });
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
        tracingEnabled: true,
        tracingSampleRate: 0.1,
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
  ['ai-tracing-sample-rate', EnhancedAiSection, '0.5', { tracingSampleRate: 0.5 }],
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
    ['ai-tracing', EnhancedAiSection, { tracingEnabled: false }],
  ])('#%s saves its own setting', async (id, Section, payload) => {
    renderSection(createElement(Section));
    fireEvent.click(await control(id));
    await waitFor(() => expect(save.mock.calls[0]?.[0]).toEqual(payload));
  });
});

describe('Enhanced AI', () => {
  it('says why nothing runs while retrieval is off, or no provider is on', async () => {
    ragConfig = { ...ragConfig, ragEnabled: false };
    const { unmount } = renderSection(<EnhancedAiSection />);
    expect(await screen.findByText(/nothing here runs while retrieval is off/i)).toBeVisible();
    unmount();
    providersOn = false;
    renderSection(<EnhancedAiSection />);
    expect(await screen.findByText(/until a provider is switched on/i)).toBeVisible();
  });

  // No provider adapter takes a temperature or a token cap, and nothing
  // reachable reads the other two, so such controls would change nothing.
  it('offers no control that nothing in the app applies', async () => {
    renderSection(<EnhancedAiSection />);
    await control('ai-llm-provider');
    expect(screen.queryByText(/temperature|max tokens|planning|streaming/i)).toBeNull();
  });
});

describe('the search index', () => {
  it.each([
    ['Rebuild', 'Clear and rebuild', rag.rebuildAll, '3 sources queued for indexing.'],
    ['Delete', 'Delete the index', rag.deleteForCompany, '42 passages deleted.'],
  ])('%s takes two presses and reports what it did', async (first, second, call, outcome) => {
    renderSection(<RagSection />);
    fireEvent.click(await screen.findByRole('button', { name: first }));
    expect(call).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: second }));
    expect(await screen.findByText(outcome)).toBeVisible();
    expect(call).toHaveBeenCalledWith('co-1');
  });

  it('says why the index was not rebuilt', async () => {
    rag.rebuildAll.mockRejectedValue(new Error('No embedding provider is allowed.'));
    renderSection(<RagSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rebuild' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear and rebuild' }));
    expect(await screen.findByText(/no embedding provider is allowed/i)).toBeVisible();
  });
});
