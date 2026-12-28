import type { QueryKey } from '@tanstack/react-query';
import type { DashboardEvent, EventType } from '@team-x/shared-types';

/** An id the payload names, or null. */
export function payloadId(event: DashboardEvent, field: 'threadId' | 'ticketId'): string | null {
  const id = (event.payload as Record<string, unknown> | null)?.[field];
  return typeof id === 'string' && id.length > 0 ? id : null;
}

function named(root: string, id: string | null): QueryKey[] {
  return id === null ? [] : [[root, id]];
}

/** The queries behind each thing the app shows. */
const QUERIES = {
  approvals: ({ companyId }) => [
    ['approvals', companyId],
    ['authority-requests', companyId],
  ],
  artifacts: ({ companyId }) => [['artifacts', companyId]],
  attachments: (event) => named('ticket-attachments', payloadId(event, 'ticketId')),
  budgets: ({ companyId }) => [
    ['budgets', 'overview', companyId],
    ['budgets', 'ledger', companyId],
    ['budgets', 'approvals', companyId],
  ],
  cloudLink: ({ companyId }) => [['cloud-link', companyId]],
  commands: ({ companyId }) => [['command-history', companyId]],
  conversation: (event) => named('chat', payloadId(event, 'threadId')),
  copilotWeights: ({ companyId }) => [['settings', 'copilot-weights', companyId]],
  extensions: ({ companyId }) => [
    ['extensions', companyId],
    ['skill-assignments', companyId],
    ['mcp', companyId],
    ['mcp-templates', companyId],
  ],
  goals: ({ companyId }) => [['goals', companyId], ['goal-detail']],
  improvement: ({ companyId }) => [['agent-improvement', companyId]],
  insights: ({ companyId }) => [['copilot-insights', companyId]],
  meetings: ({ companyId }) => [['meetings', companyId], ['meeting-detail']],
  memory: () => [['memory']],
  people: ({ companyId }) => [
    ['employees', companyId],
    ['employee-names', companyId],
    ['orgchart', companyId],
  ],
  permissions: ({ companyId }) => [['authority', companyId]],
  proactive: ({ companyId }) => [['proactive', 'state', companyId]],
  projects: ({ companyId }) => [['projects', companyId], ['project-detail']],
  routines: ({ companyId }) => [
    ['routines', companyId],
    ['routine-runs', companyId],
  ],
  schedule: ({ companyId }) => [['schedule', companyId]],
  /** Whether the last turn of each failed. Their names and places have not changed. */
  staff: ({ companyId }) => [['employees', companyId]],
  threads: ({ companyId }) => [['threads', companyId]],
  tickets: ({ companyId }) => [['tickets', companyId], ['ticket-detail']],
  usage: () => [['telemetry']],
  waiting: (event) => named('chat-waiting', payloadId(event, 'threadId')),
  /**
   * What changes a workspace, a ticket, a schedule entry or somebody's job can end or
   * free what waits in any conversation, not only the one that the event may name.
   */
  waitingAnywhere: () => [['chat-waiting']],
  vault: ({ companyId }) => [
    ['vault', 'files', companyId],
    ['vault', 'stats', companyId],
    ['vault', 'search', companyId],
  ],
  workspaces: () => [['companies']],
} satisfies Record<string, (event: DashboardEvent) => QueryKey[]>;

type Query = keyof typeof QUERIES;

/**
 * What each main-process event makes out of date. Every type is listed, so a
 * new one does not compile until someone decides what it refreshes. Runtime
 * operations poll, and are left out.
 */
const REFRESHES: Record<EventType, readonly Query[]> = {
  'work.queued': ['waiting'],
  'work.started': ['waiting', 'staff'],
  'token.delta': [],
  'thread.created': ['threads'],
  'message.persisted': ['conversation', 'waiting', 'threads', 'tickets'],
  'message.agent_to_agent': ['conversation', 'waiting', 'threads', 'tickets'],
  'work.completed': ['conversation', 'waiting', 'threads', 'tickets', 'usage', 'budgets', 'memory'],
  'work.failed': [
    'conversation',
    'waiting',
    'staff',
    'threads',
    'tickets',
    'usage',
    'budgets',
    'memory',
  ],
  'employee.status_changed': ['people'],
  'tool.called': [],
  'tool.result': [],

  'meeting.started': ['meetings', 'threads'],
  'meeting.turn': ['meetings', 'conversation'],
  'meeting.interjection': ['meetings', 'conversation'],
  'meeting.ended': ['meetings', 'tickets', 'threads'],

  'vault.file_created': ['vault', 'artifacts'],
  'vault.file_deleted': ['vault'],
  'command.executed': ['commands', 'usage', 'budgets'],

  'agent.step': ['conversation'],
  'agentic.completed': ['conversation', 'threads', 'usage', 'budgets', 'memory'],
  'agentic.failed': ['conversation', 'threads', 'usage', 'budgets', 'memory'],
  'agent.improvementRun': ['improvement', 'tickets'],
  'wakeup.scheduled': [],
  'agent.wakeup': [],

  'plan.proposed': ['projects'],
  'plan.approved': ['projects', 'goals', 'tickets'],
  'task.delegation_pending': ['approvals'],
  'task.delegation_rejected': ['approvals'],
  'task.delegated': ['approvals', 'tickets', 'threads', 'projects', 'goals'],
  'task.escalated': ['approvals', 'tickets', 'threads'],
  'review.requested': ['tickets', 'threads'],
  'review.completed': ['tickets', 'threads'],

  'copilot.insight': ['insights'],
  'copilot.analyzed': [],
  'copilot.expired': ['insights'],
  'copilot.dismissed': ['insights'],
  'copilot.weights.changed': ['copilotWeights'],

  'company.archived': ['workspaces'],
  'company.restored': ['workspaces'],
  'company.created': ['workspaces'],
  'company.updated': ['workspaces'],
  'company.deleted': ['workspaces'],
  'company.paused': ['workspaces', 'budgets'],
  'company.resumed': ['workspaces', 'budgets', 'waitingAnywhere'],
  'company.linkStarted': ['cloudLink'],
  'company.linked': ['cloudLink'],
  'company.linkFailed': ['cloudLink'],
  'company.unlinked': ['cloudLink'],
  'company.reconnected': ['cloudLink'],
  'company.packageExported': [],
  'company.packageImported': ['workspaces'],
  'company.templateInstalled': [],

  'employee.updated': ['people'],
  'employee.promoted': ['people'],
  'employee.managerSet': ['people'],
  'employee.hired': ['people'],
  'employee.fired': ['people', 'tickets', 'projects', 'schedule', 'routines', 'waitingAnywhere'],

  'routine.created': ['routines'],
  'routine.updated': ['routines'],
  'routine.deleted': ['routines'],
  'routine.runStarted': ['routines'],
  'routine.runCompleted': ['routines', 'artifacts'],
  'routine.runFailed': ['routines'],
  'schedule.created': ['schedule', 'waitingAnywhere'],
  'schedule.updated': ['schedule', 'waitingAnywhere'],
  'schedule.completed': ['schedule', 'waitingAnywhere'],
  'schedule.deleted': ['schedule', 'waitingAnywhere'],

  'budget.policyCreated': ['budgets'],
  'budget.policyUpdated': ['budgets'],
  'budget.policyDeleted': ['budgets'],
  'budget.warning': ['budgets'],
  'budget.exceeded': ['budgets'],
  'budget.approvalRequested': ['budgets', 'approvals'],
  'budget.approvalExpired': ['budgets', 'approvals'],
  'budget.companyPaused': ['budgets', 'approvals'],
  'approval.reviewed': ['approvals', 'budgets', 'permissions', 'extensions', 'artifacts'],

  'ticket.created': ['tickets', 'threads', 'schedule'],
  'ticket.updated': ['tickets', 'threads', 'schedule', 'waitingAnywhere'],
  'ticket.assigned': ['tickets', 'threads', 'schedule', 'waitingAnywhere'],
  'ticket.participantAdded': ['tickets', 'threads', 'waitingAnywhere'],
  'ticket.participantRemoved': ['tickets', 'threads', 'waitingAnywhere'],
  'ticket.closed': ['tickets', 'threads', 'schedule', 'waitingAnywhere'],
  'ticket.reopened': ['tickets', 'threads', 'schedule', 'waitingAnywhere'],
  'ticket.commentAdded': ['tickets', 'threads', 'conversation', 'waitingAnywhere'],
  'ticket.attachmentAdded': ['tickets', 'attachments'],
  'ticket.attachmentRemoved': ['tickets', 'attachments'],

  'mcp.added': ['extensions', 'permissions', 'approvals'],
  'mcp.removed': ['extensions', 'permissions', 'approvals'],
  'mcp.toggled': ['extensions'],
  'extension.installed': ['extensions', 'permissions', 'approvals'],
  'extension.removed': ['extensions', 'permissions', 'approvals'],
  'skill.assignmentUpdated': ['extensions'],

  'authority.grant.created': ['permissions'],
  'authority.grant.deleted': ['permissions'],
  'authority.request.reviewed': ['approvals', 'permissions', 'extensions'],
  'authority.violation': [],

  'project.created': ['projects', 'goals', 'schedule'],
  'project.updated': ['projects', 'goals', 'schedule'],
  'project.deleted': ['projects', 'goals', 'schedule'],
  'project.ticketLinked': ['projects'],
  'project.ticketUnlinked': ['projects'],
  'goal.created': ['goals', 'schedule'],
  'goal.updated': ['goals', 'schedule'],
  'goal.deleted': ['goals', 'schedule'],

  'proactive.goal_decomposed': ['proactive', 'goals', 'tickets'],
  'proactive.work_queued': ['proactive', 'tickets', 'threads'],
  'proactive.work_started': ['proactive'],
  'proactive.work_completed': ['proactive'],
  'proactive.blocked': ['proactive'],
  'proactive.error': ['proactive'],
  'proactive.enabled_changed': ['proactive', 'workspaces', 'waitingAnywhere'],
  'proactive.budget_blocked': ['proactive'],

  'runtime.session.started': [],
  'runtime.heartbeat': [],
  'runtime.checkout.claimed': [],
  'runtime.checkout.conflict': [],
  'runtime.execution.started': [],
  'runtime.execution.output': [],
  'runtime.execution.failed': [],
  'runtime.artifact.created': ['artifacts'],
  'runtime.session.stale': [],
  'runtime.session.recovered': [],
};

/** The cached queries an event makes out of date. */
export function queryKeysFor(event: DashboardEvent): QueryKey[] {
  const queries: readonly Query[] = REFRESHES[event.type] ?? [];
  return queries.flatMap((query) => QUERIES[query](event));
}
