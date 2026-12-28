import { EmbeddingError } from '@team-x/provider-router';
import { describe, expect, it, vi } from 'vitest';

import { type RagRebuildDeps, rebuildCompanyRagSources } from './rag-rebuild.js';

const TICKET = {
  id: 'tkt-1',
  title: 'Fix outage',
  description: 'restore service',
  status: 'open',
  priority: 'high',
  assigneeId: 'emp-1',
  labelsJson: '["prod"]',
  dueAt: null,
  slaHours: null,
};

const GOAL = {
  id: 'goal-1',
  title: 'Ship v2',
  description: 'launch the next release',
  status: 'active',
  targetDate: null,
};

const PROJECT = {
  id: 'prj-1',
  title: 'Onboarding revamp',
  description: 'replace the old flow',
  status: 'active',
  priority: 'medium',
  goalId: 'goal-1',
  leadId: 'emp-2',
};

const VAULT_FILE = {
  id: 'file-1',
  originalName: 'Playbook.md',
  mimeType: 'text/markdown',
  sizeBytes: 321,
  extractedText: 'company operating guide',
  tagsJson: '["ops"]',
};

function repoOf<T extends { id: string }>(rows: T[]) {
  return {
    listByCompany: vi.fn(() => [...rows]),
    getById: vi.fn((id: string) => rows.find((row) => row.id === id) ?? null),
  };
}

function makeDeps(overrides: Partial<RagRebuildDeps> = {}): RagRebuildDeps {
  return {
    companyId: 'c1',
    service: { indexSource: vi.fn(async () => 1), deleteBySource: vi.fn(() => 1) },
    listIndexedSourceIds: () => [],
    threadsRepo: { listByCompany: () => [] },
    messagesRepo: { listByThread: () => [] },
    meetingsRepo: { listByCompany: () => [] },
    ticketsRepo: repoOf<typeof TICKET>([]),
    goalsRepo: repoOf<typeof GOAL>([]),
    projectsRepo: repoOf<typeof PROJECT>([]),
    vaultRepo: repoOf<typeof VAULT_FILE>([]),
    ...overrides,
  };
}

function indexedIds(deps: RagRebuildDeps): string[] {
  return vi.mocked(deps.service.indexSource).mock.calls.map(([input]) => input.sourceId);
}

describe('rebuildCompanyRagSources', () => {
  it('indexes every supported source class for a company', async () => {
    const deps = makeDeps({
      threadsRepo: { listByCompany: () => [{ id: 'thread-1' }] },
      messagesRepo: { listByThread: () => [{ id: 'msg-1', content: 'message body' }] },
      meetingsRepo: { listByCompany: () => [{ id: 'mtg-1', minutesMd: 'decision log' }] },
      ticketsRepo: repoOf([TICKET]),
      goalsRepo: repoOf([GOAL]),
      projectsRepo: repoOf([PROJECT]),
      vaultRepo: repoOf([VAULT_FILE]),
    });

    const result = await rebuildCompanyRagSources(deps);

    expect(result).toEqual({ scheduled: 6, failed: 0, failureReason: null });
    const indexed = vi.mocked(deps.service.indexSource).mock.calls.map(([input]) => input);
    expect(indexed.map((entry) => `${entry.sourceType}:${entry.sourceId}`)).toEqual([
      'message:msg-1',
      'meeting_minutes:mtg-1',
      'ticket:tkt-1',
      'goal:goal-1',
      'project:prj-1',
      'vault_file:file-1',
    ]);
  });

  it('skips blank content and isolates failures', async () => {
    const error = vi.fn();
    const warn = vi.fn();
    const deps = makeDeps({
      service: {
        indexSource: vi.fn(async (input) => {
          if (input.sourceId === 'goal-1') throw new Error('boom');
          return 1;
        }),
        deleteBySource: vi.fn(() => 0),
      },
      threadsRepo: { listByCompany: () => [{ id: 'thread-1' }] },
      messagesRepo: {
        listByThread: () => [
          { id: 'msg-1', content: '   ' },
          { id: 'msg-2', content: 'useful message' },
        ],
      },
      meetingsRepo: { listByCompany: () => [{ id: 'mtg-1', minutesMd: null }] },
      goalsRepo: repoOf([GOAL]),
      logger: { error, warn },
    });

    const result = await rebuildCompanyRagSources(deps);

    expect(result).toEqual({ scheduled: 1, failed: 1, failureReason: 'boom' });
    expect(error).toHaveBeenCalledWith(
      '[rag] rebuild: indexSource failed for goal goal-1:',
      expect.any(Error),
    );
    expect(warn).toHaveBeenCalledWith('[rag] rebuild for company c1: 1 succeeded, 1 failed');
  });

  it('drops only the passages of sources that no longer exist', async () => {
    const deps = makeDeps({
      service: {
        indexSource: vi.fn(async (input) => {
          if (input.sourceId === 'goal-1') throw new Error('boom');
          return 1;
        }),
        deleteBySource: vi.fn(() => 1),
      },
      listIndexedSourceIds: () => ['goal-1', 'tkt-1', 'deleted-long-ago'],
      ticketsRepo: repoOf([TICKET]),
      goalsRepo: repoOf([GOAL]),
      logger: { error: vi.fn() },
    });

    await rebuildCompanyRagSources(deps);

    expect(vi.mocked(deps.service.deleteBySource).mock.calls).toEqual([['deleted-long-ago']]);
  });

  it('reads each source when its turn comes, not when the rebuild began', async () => {
    const tickets = [TICKET, { ...TICKET, id: 'tkt-2' }, { ...TICKET, id: 'tkt-3' }];
    const deps = makeDeps({ ticketsRepo: repoOf(tickets) });
    vi.mocked(deps.service.indexSource).mockImplementationOnce(async () => {
      tickets[1] = { ...TICKET, id: 'tkt-2', status: 'closed' };
      tickets.pop();
      return 1;
    });

    await rebuildCompanyRagSources(deps);

    expect(indexedIds(deps)).toEqual(['tkt-1', 'tkt-2']);
    expect(vi.mocked(deps.service.indexSource).mock.calls[1]?.[0].content).toContain('closed');
  });

  it('stops asking a provider that keeps failing, and counts the rest as failed', async () => {
    const tickets = Array.from({ length: 10 }, (_, i) => ({ ...TICKET, id: `tkt-${i}` }));
    const deps = makeDeps({ ticketsRepo: repoOf(tickets), logger: { error: vi.fn() } });
    vi.mocked(deps.service.indexSource).mockRejectedValue(
      new EmbeddingError('Could not reach Ollama.'),
    );

    const result = await rebuildCompanyRagSources(deps);

    expect(result).toEqual({
      scheduled: 0,
      failed: 10,
      failureReason: 'Could not reach Ollama.',
    });
    expect(indexedIds(deps)).toHaveLength(3);
    expect(deps.service.deleteBySource).not.toHaveBeenCalled();
  });
});
