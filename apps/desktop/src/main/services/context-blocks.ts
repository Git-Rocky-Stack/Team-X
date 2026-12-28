/** How each kind of record reads inside the prompt context. */

import type {
  ApprovalItem,
  ArtifactRecord,
  ContextTurn,
  RoutineRun,
  RunCheckpoint,
  ThreadDigest,
} from '@team-x/shared-types';

import { parseCompanySettings, parseStringArray } from '../db/json-columns.js';
import type { CompanyRow } from '../db/repos/companies.js';
import type { EmployeeRow } from '../db/repos/employees.js';
import type { GoalRow } from '../db/repos/goals.js';
import type { MessageRow } from '../db/repos/messages.js';
import type { ProjectRow } from '../db/repos/projects.js';
import type { TicketRow } from '../db/repos/tickets.js';

export interface ContextAssemblerEmployeesRepo {
  getById(id: string): EmployeeRow | null;
  listVisibleByCompany(companyId: string): EmployeeRow[];
}

const PROVIDER_EMPTY_ASSISTANT_TEXT =
  "I couldn't complete that reply. Provider returned no assistant text.";

function authorKindToRole(row: MessageRow): ContextTurn['role'] {
  if (row.authorKind === 'employee') return 'assistant';
  if (row.authorKind === 'system') return 'system';
  return 'user';
}

export function shouldIncludeTurn(row: MessageRow): boolean {
  const trimmed = row.content.trim();
  if (trimmed.length === 0) return false;
  if (row.authorKind !== 'user' && trimmed === PROVIDER_EMPTY_ASSISTANT_TEXT) {
    return false;
  }
  return true;
}

/** The first `length` characters, without half of a character at the end. */
export function cutText(text: string, length: number): string {
  return text.slice(0, length).replace(/[\uD800-\uDBFF]$/, '');
}

/**
 * The conversation with the message that a turn answers at the end, which is
 * where a model looks for its task. Others may have written since it was asked.
 */
export function withTaskLast(rows: MessageRow[], taskMessageId: string | undefined): MessageRow[] {
  const task = rows.find((row) => row.id === taskMessageId);
  return task ? [...rows.filter((row) => row !== task), task] : rows;
}

export function formatCompanyBlock(company: CompanyRow): string {
  const settings = parseCompanySettings(company.settingsJson);
  const lines = [`Name: ${company.name}`, `Status: ${company.status}`];
  if (settings.mission) lines.push(`Mission: ${String(settings.mission)}`);
  return lines.join('\n');
}

function formatEmployeeReference(
  employeesRepo: ContextAssemblerEmployeesRepo | undefined,
  companyId: string,
  employeeId: string | null,
): string | null {
  if (!employeeId) return null;
  const employee = employeesRepo?.getById(employeeId) ?? null;
  if (
    !employee ||
    employee.companyId !== companyId ||
    employee.isSystem ||
    employee.status === 'archived' ||
    employee.status === 'fired'
  ) {
    return 'unassigned (stored employee id is not in the active roster)';
  }
  return `${employee.name} (${employee.title})`;
}

export function formatRosterBlock(employees: EmployeeRow[]): string {
  if (employees.length === 0) {
    return 'No active non-system employees are currently rostered.';
  }
  const lines = [
    'Use these employees only when naming, tagging, or assigning work. Do not invent employee ids.',
  ];
  for (const employee of employees) {
    lines.push(`- ${employee.name} (${employee.title}, ${employee.level}); id: ${employee.id}`);
  }
  return lines.join('\n');
}

export function formatTicketBlock(
  ticket: TicketRow,
  employeesRepo?: ContextAssemblerEmployeesRepo,
  files?: string,
): string {
  const lines = [
    `Title: ${ticket.title}`,
    `Id: ${ticket.id}`,
    `Status: ${ticket.status}`,
    `Priority: ${ticket.priority}`,
  ];
  const assignee = formatEmployeeReference(employeesRepo, ticket.companyId, ticket.assigneeId);
  if (assignee) lines.push(`Assignee: ${assignee}`);
  const labels = parseStringArray(ticket.labelsJson).filter((label) => label.trim().length > 0);
  if (labels.length > 0) lines.push(`Labels: ${labels.join(', ')}`);
  if (ticket.description.trim().length > 0) {
    lines.push('Description:');
    lines.push(ticket.description.trim());
  }
  // Last, because a small budget cuts from the end.
  if (files) lines.push(files);
  return lines.join('\n');
}

function formatTimestamp(value: number | null | undefined): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

export function formatProjectBlock(
  project: ProjectRow,
  relationship?: string,
  employeesRepo?: ContextAssemblerEmployeesRepo,
): string {
  const lines = [
    `Title: ${project.title}`,
    `Status: ${project.status}`,
    `Priority: ${project.priority}`,
  ];
  if (relationship) lines.push(`Relationship: ${relationship}`);
  const lead = formatEmployeeReference(employeesRepo, project.companyId, project.leadId);
  if (lead) lines.push(`Lead: ${lead}`);
  const targetDate = formatTimestamp(project.targetDate);
  if (targetDate) lines.push(`Target date: ${targetDate}`);
  if (project.description.trim().length > 0) {
    lines.push('Description:');
    lines.push(project.description.trim());
  }
  return lines.join('\n');
}

export function formatGoalBlock(goal: GoalRow): string {
  const lines = [
    `Title: ${goal.title}`,
    `Status: ${goal.status}`,
    `Progress: ${goal.progressPct}%`,
  ];
  const targetDate = formatTimestamp(goal.targetDate);
  if (targetDate) lines.push(`Target date: ${targetDate}`);
  if (goal.description.trim().length > 0) {
    lines.push('Description:');
    lines.push(goal.description.trim());
  }
  return lines.join('\n');
}

export function formatApprovalBlock(item: ApprovalItem): string {
  const lines = [
    `Summary: ${item.summary}`,
    `Kind: ${item.kind}`,
    `Status: ${item.status}`,
    `Subject: ${item.subjectRefKind} ${item.subjectRefId}`,
  ];
  if (item.latestDecision?.rationale) {
    lines.push(`Latest rationale: ${item.latestDecision.rationale}`);
  }
  return lines.join('\n');
}

export function formatRoutineRunBlock(run: RoutineRun, routineName: string): string {
  const lines = [`Routine: ${routineName}`, `Status: ${run.status}`, `Reason: ${run.reason}`];
  if (run.ticketId) lines.push(`Ticket: ${run.ticketId}`);
  if (run.message?.trim()) lines.push(`Message: ${run.message.trim()}`);
  if (run.errorMessage?.trim()) lines.push(`Error: ${run.errorMessage.trim()}`);
  return lines.join('\n');
}

export function formatArtifactBlock(artifact: ArtifactRecord): string {
  const lines = [
    `Title: ${artifact.title}`,
    `Kind: ${artifact.kind}`,
    `Outcome: ${artifact.outcomeKind}`,
    `Status: ${artifact.status}`,
  ];
  if (artifact.summary?.trim()) lines.push(`Summary: ${artifact.summary.trim()}`);
  if (artifact.uri) lines.push(`URI: ${artifact.uri}`);
  return lines.join('\n');
}

export function formatDigestBlock(digest: ThreadDigest): string {
  const lines = [digest.summary.trim()];
  if (digest.pinnedFacts.length > 0) {
    lines.push('');
    lines.push('Pinned facts:');
    for (const fact of digest.pinnedFacts) {
      lines.push(`- ${fact.fact}`);
    }
  }
  return lines.join('\n');
}

export function formatCheckpointBlock(checkpoint: RunCheckpoint): string {
  const lines = [checkpoint.progressSummary];
  if (checkpoint.objective?.trim()) lines.unshift(`Objective: ${checkpoint.objective.trim()}`);
  if (checkpoint.blockers.length > 0) {
    lines.push('');
    lines.push('Blockers:');
    for (const blocker of checkpoint.blockers) {
      lines.push(`- ${blocker.kind}: ${blocker.summary}`);
    }
  }
  if (checkpoint.nextAction?.trim()) {
    lines.push('');
    lines.push(`Next action: ${checkpoint.nextAction.trim()}`);
  }
  return lines.join('\n');
}

export function toTurn(
  row: MessageRow,
  countTokens: (text: string) => number,
  taskMessageId?: string,
): ContextTurn {
  return {
    messageId: row.id,
    // The app writes some tasks itself. A model takes a system message as background.
    role: row.id === taskMessageId ? 'user' : authorKindToRole(row),
    authorId: row.authorId,
    authorKind: row.authorKind as ContextTurn['authorKind'],
    content: row.content,
    createdAt: row.createdAt,
    estimatedTokens: countTokens(row.content),
  };
}
