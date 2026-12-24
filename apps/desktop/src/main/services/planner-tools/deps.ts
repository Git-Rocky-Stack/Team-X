/** What the planner tools are given, their limits, and the helpers they share. */

import { randomUUID } from 'node:crypto';

import type { ToolContext } from '@team-x/intelligence';
import {
  type Capability,
  type EmployeeLevel,
  LEVEL_RANK,
  type RoleSpec,
  getLevelRank,
  normalizeLevel,
} from '@team-x/shared-types';

import type { EmployeesRepo } from '../../db/repos/employees.js';
import type { AppendMessageInput } from '../../db/repos/messages.js';
import type { PendingDelegationsRepo } from '../../db/repos/pending-delegations.js';
import type { createProjectsRepo } from '../../db/repos/projects.js';
import type { TicketsRepo } from '../../db/repos/tickets.js';

/** The limits used when `deps.getPlanner` is not given, and the scorer's own constants. */
export const PLANNER_DEFAULTS = Object.freeze({
  /** Maximum number of subtasks emitted per `decompose_project` call. */
  maxTickets: 10,
  /** Maximum nesting depth of subtask-of-subtask in a decomposition. */
  maxDepth: 2,
  /** The lowest level that may use `decompose_project`. */
  approvalLevel: 'management' as const,
  /** Consecutive delegation failures before `task.escalated` fires. */
  escalationThreshold: 3,
  /** Per-assignee open-ticket cap used as the load-ratio denominator. */
  loadDenominator: 5,
  /** Average-completion ceiling (ms) used to normalize past performance. */
  pastPerformanceCeilingMs: 48 * 60 * 60 * 1000,
} as const);

type ProjectsRepo = ReturnType<typeof createProjectsRepo>;

export interface WriteSideEventBus {
  emit<T>(input: {
    type: string;
    companyId: string;
    actorId: string;
    actorKind: string;
    payload: T;
  }): unknown;
}

/** Asks the actor's own model. The call is admitted, recorded and charged on its own. */
export type WriteSideCompleteFn = (req: {
  readonly system: string;
  readonly prompt: string;
  readonly signal: AbortSignal;
}) => Promise<{ readonly text: string }>;

export interface WriteSideOrchestrator {
  /** Return true if the employee has a resolvable provider (configured and enabled). */
  canResolveProvider(employeeId: string): Promise<boolean>;
}

export interface WriteSideWorkloadProvider {
  openTicketCount(employeeId: string): number;
  inMeeting(employeeId: string): boolean;
  avgCompletionMs(employeeId: string, subtaskType: string): number | null;
}

export interface WriteSideRoleLookup {
  getSpec(roleId: string): RoleSpec | null;
}

/** What Settings, Agents, Task planning holds, plus the scorer's constants. */
export interface PlannerSettings {
  readonly maxTickets: number;
  readonly maxDepth: number;
  readonly approvalLevel: EmployeeLevel;
  readonly escalationThreshold: number;
  readonly loadDenominator: number;
  readonly pastPerformanceCeilingMs: number;
}

/** Counts, per plan, the delegations and reviews that failed in a row. */
export interface EscalationTracker {
  failures(planId: string): number;
  recordFailure(planId: string): number;
  resetPlan(planId: string): void;
}

export function createInMemoryEscalationTracker(): EscalationTracker {
  const counts = new Map<string, number>();
  return {
    failures(planId) {
      return counts.get(planId) ?? 0;
    },
    recordFailure(planId) {
      const next = (counts.get(planId) ?? 0) + 1;
      counts.set(planId, next);
      return next;
    },
    resetPlan(planId) {
      counts.delete(planId);
    },
  };
}

export interface AgenticToolsWriteDeps {
  /** Company the loop is scoped to. */
  readonly companyId: string;
  /** Employee invoking the tool — written into bus events as `actorId`. */
  readonly actorId: string;
  readonly actorKind?: string;
  readonly employeesRepo: EmployeesRepo;
  readonly ticketsRepo: TicketsRepo;
  /** Where a review says on the ticket that its assignee has left. */
  readonly messagesRepo: { append(input: AppendMessageInput): string };
  readonly projectsRepo: ProjectsRepo;
  /** Where `delegate_subtask` parks its work until a person approves it in the inbox. */
  readonly pendingDelegationsRepo: PendingDelegationsRepo;
  readonly bus: WriteSideEventBus;
  readonly orchestrator: WriteSideOrchestrator;
  readonly providerComplete: WriteSideCompleteFn;
  readonly workload: WriteSideWorkloadProvider;
  readonly roleLookup?: WriteSideRoleLookup;
  readonly escalationTracker?: EscalationTracker;
  readonly getPlanner?: () => PlannerSettings;
  readonly newId?: () => string;
  readonly now?: () => number;
}

export function checkAborted(ctx: ToolContext): void {
  if (ctx.signal.aborted) {
    throw new Error('canceled');
  }
}

export function newPlanId(deps: AgenticToolsWriteDeps): string {
  return deps.newId?.() ?? randomUUID();
}

export function plannerOf(deps: AgenticToolsWriteDeps): PlannerSettings {
  return deps.getPlanner?.() ?? PLANNER_DEFAULTS;
}

/** One tracker per run: `deps` is built once for each. */
const trackers = new WeakMap<AgenticToolsWriteDeps, EscalationTracker>();

export function trackerOf(deps: AgenticToolsWriteDeps): EscalationTracker {
  if (deps.escalationTracker) return deps.escalationTracker;
  const tracker = trackers.get(deps) ?? createInMemoryEscalationTracker();
  trackers.set(deps, tracker);
  return tracker;
}

export function capabilitiesForEmployee(
  deps: AgenticToolsWriteDeps,
  employee: { readonly roleId?: string },
): readonly Capability[] {
  if (!employee.roleId || !deps.roleLookup) return [];
  return deps.roleLookup.getSpec(employee.roleId)?.frontmatter.capabilities ?? [];
}

/** The system agent plans for the person at the keyboard, so it always may. */
export function isApprovedLevel(level: string, planner: PlannerSettings): boolean {
  if (normalizeLevel(level) === 'system') return true;
  const rank = getLevelRank(level);
  return rank !== null && rank <= LEVEL_RANK[planner.approvalLevel];
}
