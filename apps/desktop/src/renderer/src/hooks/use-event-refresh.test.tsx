/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { type QueryKey, useQueryClient } from '@tanstack/react-query';
import { type DashboardEvent, EVENT_TYPES, type EventType } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import { useEventRefresh } from './use-event-refresh.js';

import { queryKeysFor } from '@/lib/event-refresh.js';
import { installBridge, renderQueryHook } from '@/test/harness';

const event = (type: EventType, payload: object = {}, companyId = 'co-1') =>
  ({ id: 'evt', type, companyId, actorId: 'user', actorKind: 'user', payload }) as DashboardEvent;

const LIVE_EVENTS: readonly EventType[] = [
  'message.persisted',
  'message.agent_to_agent',
  'work.completed',
  'work.failed',
];
const TICKET_LIST: readonly EventType[] = [
  'ticket.created',
  'ticket.updated',
  'ticket.assigned',
  'ticket.participantAdded',
  'ticket.participantRemoved',
  'ticket.closed',
  'ticket.reopened',
  'ticket.commentAdded',
  'ticket.attachmentAdded',
  'ticket.attachmentRemoved',
  'task.delegated',
  'task.escalated',
];
const PEOPLE: readonly EventType[] = [
  'employee.hired',
  'employee.updated',
  'employee.fired',
  'employee.promoted',
  'employee.managerSet',
];
const MEETINGS: readonly EventType[] = [
  'meeting.started',
  'meeting.turn',
  'meeting.interjection',
  'meeting.ended',
];
const PROJECTS: readonly EventType[] = [
  'project.created',
  'project.updated',
  'project.deleted',
  'project.ticketLinked',
  'project.ticketUnlinked',
  'plan.proposed',
  'plan.approved',
  'task.delegated',
];
const GOALS: readonly EventType[] = [
  'goal.created',
  'goal.updated',
  'goal.deleted',
  'plan.approved',
  'task.delegated',
  'project.created',
  'project.updated',
  'project.deleted',
];
const RUNS_ENDED: readonly EventType[] = [
  'command.executed',
  'agentic.completed',
  'agentic.failed',
  'work.completed',
  'work.failed',
];
const APPROVALS: readonly EventType[] = [
  'approval.reviewed',
  'budget.approvalRequested',
  'budget.approvalExpired',
  'task.delegation_pending',
  'task.delegation_rejected',
  'task.delegated',
  'task.escalated',
  'authority.request.reviewed',
  'extension.installed',
  'extension.removed',
  'mcp.added',
  'mcp.removed',
];

/** What must be refetched, and every event that has to do it. */
const EXPECTED: readonly [name: string, key: QueryKey, types: readonly EventType[]][] = [
  [
    'tickets',
    ['tickets', 'co-1'],
    [...TICKET_LIST, ...LIVE_EVENTS, 'review.requested', 'employee.fired'],
  ],
  ['the open ticket', ['ticket-detail'], [...TICKET_LIST, 'employee.fired']],
  ['threads', ['threads', 'co-1'], [...LIVE_EVENTS, 'ticket.closed', 'agentic.completed']],
  ['employees', ['employees', 'co-1'], [...PEOPLE, 'work.started', 'work.failed']],
  ['the names of past employees', ['employee-names', 'co-1'], PEOPLE],
  ['the org chart', ['orgchart', 'co-1'], PEOPLE],
  ['meetings', ['meetings', 'co-1'], MEETINGS],
  ['the open meeting', ['meeting-detail'], MEETINGS],
  ['projects', ['projects', 'co-1'], [...PROJECTS, 'employee.fired']],
  ['the open project', ['project-detail'], [...PROJECTS, 'employee.fired']],
  ['goals', ['goals', 'co-1'], GOALS],
  ['the open goal', ['goal-detail'], GOALS],
  [
    'the schedule',
    ['schedule', 'co-1'],
    [
      'schedule.created',
      'schedule.updated',
      'schedule.completed',
      'schedule.deleted',
      'ticket.created',
      'ticket.updated',
      'ticket.assigned',
      'ticket.closed',
      'ticket.reopened',
      'project.created',
      'project.updated',
      'project.deleted',
      'goal.created',
      'goal.updated',
      'goal.deleted',
      'employee.fired',
    ],
  ],
  ['vault files', ['vault', 'files', 'co-1'], ['vault.file_created', 'vault.file_deleted']],
  ['vault totals', ['vault', 'stats', 'co-1'], ['vault.file_created', 'vault.file_deleted']],
  ['a vault search', ['vault', 'search', 'co-1'], ['vault.file_created', 'vault.file_deleted']],
  [
    'artifacts',
    ['artifacts', 'co-1'],
    ['routine.runCompleted', 'approval.reviewed', 'vault.file_created', 'runtime.artifact.created'],
  ],
  ['usage', ['telemetry'], RUNS_ENDED],
  ['approvals', ['approvals', 'co-1'], APPROVALS],
  [
    'spending',
    ['budgets', 'overview', 'co-1'],
    [
      'budget.policyCreated',
      'budget.policyUpdated',
      'budget.policyDeleted',
      'budget.warning',
      'budget.exceeded',
      'budget.approvalRequested',
      'budget.approvalExpired',
      'budget.companyPaused',
      'approval.reviewed',
      ...RUNS_ENDED,
    ],
  ],
  [
    'routines',
    ['routines', 'co-1'],
    [
      'routine.created',
      'routine.updated',
      'routine.deleted',
      'routine.runStarted',
      'routine.runCompleted',
      'routine.runFailed',
    ],
  ],
  [
    'routine runs',
    ['routine-runs', 'co-1'],
    ['routine.runStarted', 'routine.runCompleted', 'routine.runFailed'],
  ],
  ['the command log', ['command-history', 'co-1'], ['command.executed']],
  [
    'Copilot insights',
    ['copilot-insights', 'co-1'],
    ['copilot.insight', 'copilot.dismissed', 'copilot.expired'],
  ],
  [
    'the workspace list',
    ['companies'],
    [
      'company.created',
      'company.updated',
      'company.archived',
      'company.restored',
      'company.deleted',
      'company.packageImported',
      'proactive.enabled_changed',
    ],
  ],
  [
    'proactive work',
    ['proactive', 'state', 'co-1'],
    EVENT_TYPES.filter((type) => type.startsWith('proactive.')),
  ],
];

describe('what an event refreshes', () => {
  it.each(EXPECTED)('%s', (_name, key, types) => {
    for (const type of types) expect(queryKeysFor(event(type)), type).toContainEqual(key);
  });

  it('names the workspace the event came from', () => {
    expect(queryKeysFor(event('ticket.created', {}, 'co-2'))).toContainEqual(['tickets', 'co-2']);
  });

  it('refreshes the conversation and the attachments the payload names', () => {
    expect(queryKeysFor(event('work.completed', { threadId: 'thread-1' }))).toContainEqual([
      'chat',
      'thread-1',
    ]);
    expect(queryKeysFor(event('ticket.attachmentAdded', { ticketId: 'tick-1' }))).toContainEqual([
      'ticket-attachments',
      'tick-1',
    ]);
    const keys = queryKeysFor(event('ticket.attachmentRemoved', {})).map(([root]) => root);
    expect(keys).not.toContain('ticket-attachments');
  });

  it('leaves everything alone while text streams in', () => {
    expect(queryKeysFor(event('token.delta', { threadId: 'thread-1' }))).toEqual([]);
  });

  it('ignores an event it has never heard of', () => {
    expect(queryKeysFor(event('later.version' as EventType))).toEqual([]);
  });
});

describe('useEventRefresh', () => {
  function setup() {
    const { emit } = installBridge();
    const { result, unmount } = renderQueryHook(() => {
      useEventRefresh();
      return useQueryClient();
    });
    const client = result.current;
    client.setQueryData(['tickets', 'co-1'], []);
    client.setQueryData(['tickets', 'co-2'], []);
    const isStale = (key: QueryKey) => client.getQueryState(key)?.isInvalidated;
    return { emit, unmount, isStale };
  }

  it('marks what changed as stale, in the workspace it changed in', () => {
    const { emit, isStale } = setup();
    emit(event('ticket.closed', {}, 'co-2'));
    expect(isStale(['tickets', 'co-2'])).toBe(true);
    expect(isStale(['tickets', 'co-1'])).toBe(false);
  });

  it('stops listening when it goes away', () => {
    const { emit, unmount, isStale } = setup();
    unmount();
    emit(event('ticket.closed'));
    expect(isStale(['tickets', 'co-1'])).toBe(false);
  });
});
