import {
  type Employee,
  type EventType,
  type PauseReason,
  wasWorkStopped,
} from '@team-x/shared-types';

import { intentLabel } from '../command/intent-labels.js';

import type { LampTone } from '@/components/console/index.js';
import { errorMessage } from '@/lib/errors.js';
import { formatDuration, formatUsd, humanize, plural } from '@/lib/format.js';
import { runEndReason, stopReason } from '@/lib/run-end-reason.js';

type Payload = Record<string, unknown>;
type NameOf = (employeeId: unknown) => string | undefined;
type Part = string | false | null | undefined;

interface EventEntry {
  /** Only where the event's own name does not read as words. */
  label?: string;
  /** Green finished well, amber waits for a person, red failed. Unlit for everything else. */
  tone?: LampTone;
  /** What the event says instead when the work was stopped on purpose and did not fail. */
  stopped?: (payload: Payload) => { label: string; detail?: string } | false;
  /** What the row says beyond its label. Defaults to the subject's title or name. */
  detail?: (payload: Payload, nameOf: NameOf) => Part[];
}

export interface EventDescription {
  label: string;
  tone: LampTone;
  detail: string;
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

/** An error as it was stored, without the tag its handler put in front. */
const cause = (value: unknown): string | undefined => {
  const raw = text(value);
  return raw && errorMessage(raw);
};

const words = (value: unknown): string | undefined => {
  const raw = text(value);
  return raw && humanize(raw).toLowerCase();
};

const amount = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const duration = (value: unknown): string | undefined => {
  const ms = amount(value);
  return ms === undefined ? undefined : formatDuration(ms);
};

/** `3 steps`, or nothing when the count is missing or zero. */
const counted = (value: unknown, noun: string): string | undefined => {
  const total = amount(value);
  return total ? plural(total, noun) : undefined;
};

const subject = (payload: Payload): Part[] => [
  text(payload.title) ?? text(payload.name) ?? text(payload.originalName),
];

/** `assigneeId` is shown as assignee, `modelPref` as model. */
const fieldName = (key: unknown): string | undefined =>
  words(typeof key === 'string' ? key.replace(/(Id|Pref)$/, '') : key);

const PAUSE_NAMES: Record<PauseReason, string> = {
  meeting: 'for a meeting',
  budget: 'by its budget',
  person: 'by a person',
};

const pause = (payload: Payload): Part[] => [PAUSE_NAMES[payload.reason as PauseReason]];

/** The field, and what it changed from and to where the event says so. */
const changedField = (key: unknown, { priorityChange }: Payload): string | undefined => {
  const change = key === 'priority' && (priorityChange as Payload | undefined);
  return change ? `priority from ${words(change.from)} to ${words(change.to)}` : fieldName(key);
};

const changed = (payload: Payload): Part[] => [
  ...subject(payload),
  Array.isArray(payload.patchedKeys) &&
    `changed ${payload.patchedKeys.map((key) => changedField(key, payload)).join(', ')}`,
];

const person = (payload: Payload, nameOf: NameOf): Part[] => [
  text(payload.name) ?? nameOf(payload.employeeId),
  text(payload.title),
];

const connection = (payload: Payload): Part[] => [
  text(payload.name),
  payload.enabled === true && 'turned on',
  payload.enabled === false && 'turned off',
  text(payload.transport),
];

const extension = (payload: Payload): Part[] => [
  text(payload.name),
  words(payload.sourceKind),
  text(payload.sourceRef),
];

const grant = (payload: Payload): Part[] => [
  words(payload.decision),
  words(payload.permission),
  words(payload.resourceKind),
  text(payload.resourceId),
];

const workspacePackage = (payload: Payload): Part[] => [
  text(payload.templateName),
  words(payload.mode),
  words(payload.sharingMode),
];

const runtime = (payload: Payload): Part[] => [
  words(payload.adapterKind),
  words(payload.status),
  cause(payload.message),
];

const spend = (payload: Payload): Part[] => {
  const spent = amount(payload.currentSpendUsd);
  const cap = amount(payload.hardCapUsd) ?? amount(payload.requireApprovalAboveUsd);
  return [
    words(payload.scopeKind),
    spent !== undefined && cap !== undefined
      ? `${formatUsd(spent)} of ${formatUsd(cap)}`
      : cap !== undefined && `cap ${formatUsd(cap)}`,
  ];
};

const failure = (payload: Payload): Part[] => [
  words(payload.reason),
  cause(payload.message) ?? cause(payload.error) ?? cause(payload.errorMessage),
];

const run = (payload: Payload): Part[] => {
  const tokens =
    (amount(payload.promptTokens) ?? amount(payload.tokensIn) ?? 0) +
    (amount(payload.completionTokens) ?? amount(payload.tokensOut) ?? 0);
  return [
    counted(payload.totalSteps, 'step'),
    counted(tokens, 'token'),
    duration(payload.latencyMs ?? payload.durationMs),
  ];
};

/** How the audit log and the timeline read each event. A type with no entry gets its name in words. */
const EVENTS: Partial<Record<EventType, EventEntry>> = {
  'work.started': { detail: (p) => [text(p.model)] },
  'work.completed': { tone: 'go', detail: run },
  'work.failed': {
    tone: 'fault',
    detail: failure,
    stopped: (p) => wasWorkStopped(p) && { label: 'Work stopped', detail: stopReason(p.error) },
  },
  'thread.created': { label: 'Conversation opened' },
  'message.agent_to_agent': {
    label: 'Message between employees',
    detail: (p, nameOf) => [nameOf(p.toEmployeeId) && `to ${nameOf(p.toEmployeeId)}`],
  },
  'employee.status_changed': { label: 'Employee status changed', detail: (p) => [words(p.status)] },
  'tool.called': { detail: (p) => [text(p.toolName)] },
  'tool.result': {
    label: 'Tool answered',
    detail: (p) => [text(p.toolName), p.success === false && 'failed'],
  },

  'meeting.started': { detail: (p) => [text(p.agenda)] },
  'meeting.ended': { tone: 'go', detail: (p) => [counted(p.actionItemCount, 'action item')] },

  'command.executed': {
    label: 'Command',
    detail: (p) => {
      const intent = text(p.intent);
      const typed = text(p.rawText);
      return [
        intent && intentLabel(intent),
        typed && `“${typed}”`,
        duration(p.durationMs),
        p.outcome === 'error' && 'failed',
      ];
    },
  },

  'agent.step': {
    detail: (p) => [amount(p.stepIndex) !== undefined && `step ${p.stepIndex}`, words(p.kind)],
  },
  'agentic.completed': { label: 'Agent run finished', tone: 'go', detail: run },
  'agentic.failed': {
    label: 'Agent run failed',
    tone: 'fault',
    detail: (p) => [typeof p.reason === 'string' && runEndReason(p.reason), text(p.message)],
    stopped: (p) =>
      p.reason === 'canceled' && { label: 'Agent run stopped', detail: stopReason(p.message) },
  },
  'agent.improvementRun': { label: 'Improvement run' },
  'agent.wakeup': { label: 'Agent woken' },

  'plan.proposed': {
    tone: 'hold',
    detail: (p) => [counted(p.subtaskCount, 'subtask'), p.truncated === true && 'shortened'],
  },
  'plan.approved': {
    tone: 'go',
    detail: (p) => [Array.isArray(p.ticketIds) && plural(p.ticketIds.length, 'ticket')],
  },
  'task.delegation_pending': {
    label: 'Delegation waiting',
    tone: 'hold',
    detail: (p) => [text(p.subtaskTitle), text(p.assigneeName) && `to ${text(p.assigneeName)}`],
  },
  'task.delegation_rejected': {
    label: 'Delegation rejected',
    detail: (p) => [text(p.subtaskTitle), text(p.rationale)],
  },
  'task.delegated': {
    detail: (p) => [
      text(p.assigneeName) && `to ${text(p.assigneeName)}`,
      p.fallbackUsed === true && 'second choice',
      (amount(p.attemptCount) ?? 0) > 1 && counted(p.attemptCount, 'attempt'),
    ],
  },
  'task.escalated': { tone: 'hold', detail: (p) => [text(p.reason)] },
  'review.requested': {
    tone: 'hold',
    detail: (p, nameOf) => [nameOf(p.reviewerId) && `from ${nameOf(p.reviewerId)}`],
  },
  'review.completed': {
    tone: 'go',
    detail: (p) => [
      words(p.outcome),
      p.escalated === true && 'escalated',
      p.superseded === true && 'too late to count',
    ],
  },

  'copilot.insight': {
    detail: (p) => [text(p.title), words(p.category), words(p.severity)],
  },
  'copilot.analyzed': {
    label: 'Copilot analysis',
    detail: (p) => [
      words(p.reason),
      counted(p.insightsGenerated, 'new insight'),
      amount(p.insightsMerged) ? `${p.insightsMerged} merged` : null,
      amount(p.insightsExpired) ? `${p.insightsExpired} expired` : null,
      duration(p.durationMs),
      cause(p.errorMessage),
    ],
  },
  'copilot.expired': { label: 'Copilot insight expired' },
  'copilot.dismissed': { label: 'Copilot insight dismissed' },
  'copilot.weights.changed': {
    label: 'Copilot priorities changed',
    detail: (p) => [
      Array.isArray(p.changedKeys) && p.changedKeys.map((key) => words(key)).join(', '),
    ],
  },

  'company.archived': { label: 'Workspace archived' },
  'company.restored': { label: 'Workspace restored' },
  'company.paused': { label: 'Workspace paused', tone: 'hold', detail: pause },
  'company.resumed': { label: 'Workspace resumed', detail: pause },
  'company.created': { label: 'Workspace created' },
  'company.updated': { label: 'Workspace updated', detail: changed },
  'company.deleted': { label: 'Workspace deleted' },
  'company.linkStarted': { label: 'Cloud link started' },
  'company.linked': { label: 'Cloud linked', tone: 'go' },
  'company.linkFailed': {
    label: 'Cloud link failed',
    tone: 'fault',
    detail: (p) => [words(p.action), cause(p.error)],
  },
  'company.unlinked': { label: 'Cloud unlinked' },
  'company.reconnected': { label: 'Cloud reconnected', tone: 'go' },
  'company.packageExported': { label: 'Workspace exported', detail: workspacePackage },
  'company.packageImported': { label: 'Workspace imported', detail: workspacePackage },
  'company.templateInstalled': { label: 'Template installed', detail: workspacePackage },

  'employee.hired': { detail: person },
  'employee.fired': { detail: person },
  'employee.updated': { detail: changed },
  'employee.promoted': {
    detail: (p, nameOf) => [
      nameOf(p.employeeId),
      text(p.previousTitle) && text(p.newTitle)
        ? `${text(p.previousTitle)} to ${text(p.newTitle)}`
        : text(p.newTitle),
    ],
  },
  'employee.managerSet': {
    label: 'Reporting line changed',
    detail: (p, nameOf) => [
      nameOf(p.employeeId),
      p.managerId === null
        ? 'reports to nobody'
        : nameOf(p.managerId) && `to ${nameOf(p.managerId)}`,
    ],
  },

  'routine.runStarted': { label: 'Routine started', detail: (p) => [words(p.reason)] },
  'routine.runCompleted': {
    label: 'Routine finished',
    tone: 'go',
    detail: (p) => [words(p.reason)],
  },
  'routine.runFailed': { label: 'Routine failed', tone: 'fault', detail: failure },
  'routine.updated': { detail: changed },

  'budget.policyCreated': { label: 'Budget created', detail: spend },
  'budget.policyUpdated': { label: 'Budget updated', detail: spend },
  'budget.policyDeleted': { label: 'Budget deleted', detail: spend },
  'budget.warning': { tone: 'hold', detail: spend },
  'budget.exceeded': { tone: 'fault', detail: spend },
  'budget.approvalRequested': { label: 'Spending approval asked', tone: 'hold', detail: spend },
  'budget.approvalExpired': { label: 'Spending approval expired' },
  'budget.companyPaused': { label: 'Budget paused the workspace', tone: 'fault', detail: spend },

  'approval.reviewed': { detail: (p) => [words(p.approvalKind), words(p.decision)] },

  'ticket.updated': { detail: changed },
  'ticket.assigned': {
    detail: (p, nameOf) => [nameOf(p.assigneeId) && `to ${nameOf(p.assigneeId)}`],
  },
  'ticket.participantAdded': { label: 'Participant added', detail: person },
  'ticket.participantRemoved': { label: 'Participant removed', detail: person },
  'ticket.closed': { tone: 'go' },
  'ticket.commentAdded': { label: 'Ticket comment' },
  'ticket.attachmentAdded': { label: 'File attached' },
  'ticket.attachmentRemoved': { label: 'Attachment removed' },

  'mcp.added': { label: 'MCP server added', detail: connection },
  'mcp.removed': { label: 'MCP server removed', detail: connection },
  'mcp.toggled': { label: 'MCP server switched', detail: connection },
  'extension.installed': { detail: extension },
  'extension.removed': { detail: extension },
  'skill.assignmentUpdated': {
    label: 'Skill assignment',
    detail: (p, nameOf) => [
      text(p.employeeId) ? nameOf(p.employeeId) : 'everyone',
      p.enabled === true ? 'on' : 'off',
    ],
  },

  'authority.grant.created': { label: 'Permission granted', detail: grant },
  'authority.grant.deleted': { label: 'Permission removed', detail: grant },
  'authority.request.reviewed': { label: 'Permission reviewed', detail: grant },
  'authority.violation': {
    label: 'Permission refused',
    tone: 'fault',
    detail: (p) => [words(p.resourceKind), text(p.resourceId), words(p.reason)],
  },

  'project.updated': { detail: changed },
  'project.ticketLinked': { label: 'Ticket linked to project' },
  'project.ticketUnlinked': { label: 'Ticket unlinked from project' },
  'goal.updated': { detail: changed },
  'schedule.updated': { detail: changed },

  'proactive.goal_decomposed': { label: 'Goal broken down' },
  'proactive.work_queued': { label: 'Proactive work queued' },
  'proactive.work_started': { label: 'Proactive work started' },
  'proactive.work_completed': { label: 'Proactive work finished', tone: 'go' },
  'proactive.blocked': { label: 'Proactive work blocked', tone: 'hold', detail: failure },
  'proactive.error': { label: 'Proactive work failed', tone: 'fault', detail: failure },
  'proactive.enabled_changed': { label: 'Proactive work switched' },
  'proactive.budget_blocked': { label: 'Proactive work over budget', tone: 'hold' },

  'runtime.session.started': { label: 'Runtime started', detail: runtime },
  'runtime.heartbeat': { detail: runtime },
  'runtime.checkout.claimed': { label: 'Runtime took a ticket', detail: runtime },
  'runtime.checkout.conflict': {
    label: 'Runtime conflict',
    tone: 'fault',
    detail: (p, nameOf) => [
      nameOf(p.conflictingEmployeeId) && `held by ${nameOf(p.conflictingEmployeeId)}`,
      text(p.message),
    ],
  },
  'runtime.execution.started': { label: 'Runtime working', detail: runtime },
  'runtime.execution.output': { label: 'Runtime output', detail: runtime },
  'runtime.execution.failed': {
    label: 'Runtime failed',
    tone: 'fault',
    detail: runtime,
    // Its program was told to end.
    stopped: (p) => p.status === 'ended' && { label: 'Runtime stopped' },
  },
  'runtime.artifact.created': { label: 'Runtime artifact', detail: runtime },
  'runtime.session.stale': { label: 'Runtime not answering', tone: 'hold', detail: runtime },
  'runtime.session.recovered': { label: 'Runtime recovered', tone: 'go', detail: runtime },
};

function entryFor(eventType: string): EventEntry {
  return Object.hasOwn(EVENTS, eventType) ? (EVENTS[eventType as EventType] ?? {}) : {};
}

/** `null` when the stored text is not a JSON object. */
export function parsePayload(json: string): Payload | null {
  try {
    const parsed: unknown = JSON.parse(json);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Payload)
      : null;
  } catch {
    return null;
  }
}

export function eventLabel(eventType: string): string {
  return entryFor(eventType).label ?? humanize(eventType);
}

/** An event in words. `payload` is null when what was stored could not be read. */
export function describeEvent(
  eventType: string,
  payload: Payload | null,
  employees: readonly Pick<Employee, 'id' | 'name'>[],
): EventDescription {
  const { tone = 'off', detail = subject, stopped } = entryFor(eventType);
  const nameOf: NameOf = (id) => employees.find((employee) => employee.id === id)?.name;
  const stop = payload && stopped?.(payload);
  if (stop) {
    const what = stop.detail ?? detail(payload, nameOf).filter(Boolean).join(', ');
    return { label: stop.label, tone: 'off', detail: what };
  }
  return {
    label: eventLabel(eventType),
    tone,
    detail: payload ? detail(payload, nameOf).filter(Boolean).join(', ') : '',
  };
}
