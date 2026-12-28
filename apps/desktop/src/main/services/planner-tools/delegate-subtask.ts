import type { Tool } from '@team-x/intelligence';
import type { EventType } from '@team-x/shared-types';
import { z } from 'zod';

import {
  type AgenticToolsWriteDeps,
  capabilitiesForEmployee,
  checkAborted,
  plannerOf,
  trackerOf,
} from './deps.js';
import {
  type ScoreBreakdown,
  type SubtaskHint,
  deriveSubtaskType,
  scoreEmployeeWithBreakdown,
} from './scoring.js';

/**
 * Result envelope for `delegate_subtask`.
 *
 * C4 (audit 2026-05-07) — the tool no longer creates tickets directly.
 * It writes a `pending_delegations` row that the operator must approve
 * via the inbox. The materialization (ticket insert + queue + bus
 * emits) happens in `approval-inbox-service.ts` on operator approval.
 *
 * The result therefore carries the pending-delegation id (not a ticket
 * id), `status: 'pending_approval'`, and the four-component score
 * breakdown so the LLM has visibility into the assignment rationale
 * for its next-turn reasoning.
 */
export interface DelegationResult {
  readonly pendingDelegationId: string;
  readonly assigneeId: string;
  readonly assigneeName: string;
  readonly status: 'pending_approval';
  readonly fallbackUsed: boolean;
  readonly attemptCount: number;
  /** Final aggregate score in [0, 1]. */
  readonly assigneeScore: number;
  /** Score breakdown for the chosen assignee (each in [0, 1]). */
  readonly scoreBreakdown: ScoreBreakdown;
}

const delegateSubtaskSchema = z
  .object({
    planId: z.string().min(1),
    subtaskTitle: z.string().trim().min(1).max(280),
    description: z.string().trim().max(8000).optional(),
    assigneeId: z.string().min(1),
    parentProjectId: z.string().min(1).optional(),
    priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
    /** Optional list of candidate fallback assignees, score-ordered desc. */
    fallbackAssigneeIds: z.array(z.string().min(1)).max(10).optional(),
    subtaskType: z.string().trim().min(1).optional(),
  })
  .strict();

type DelegateArgs = z.infer<typeof delegateSubtaskSchema>;

export function buildDelegateSubtaskTool(
  deps: AgenticToolsWriteDeps,
): Tool<DelegateArgs, DelegationResult | { error: string; reason: string }> {
  return {
    name: 'delegate_subtask',
    description:
      'Park a delegation in the operator approval inbox. C4 (audit ' +
      '2026-05-07) moved the amber gate from the command-palette layer to ' +
      'this tool — no ticket is created until the operator approves it ' +
      'in the inbox. Required: `planId` (provenance from a prior ' +
      '`decompose_project` call), `subtaskTitle`, `assigneeId`. Optional: ' +
      '`description`, `parentProjectId` (project linkage applied on ' +
      'approval), `priority` (low|medium|high|critical), ' +
      '`fallbackAssigneeIds` (score-ordered list used when the primary ' +
      'assignee is unavailable), `subtaskType` ' +
      '(design|implement|review|test|deploy|document|research). Returns ' +
      '`{pendingDelegationId, assigneeId, assigneeName, status: ' +
      "'pending_approval', fallbackUsed, attemptCount, assigneeScore, " +
      'scoreBreakdown}`. Emits `task.delegation_pending` with the four ' +
      'score components (role_fit, load, availability, past_performance). ' +
      'On `planner_escalation_threshold` consecutive failures, also emits ' +
      "`task.escalated` and reassigns to the candidate's manager. The " +
      'ticket itself is not created — and no `task.delegated` event ' +
      'fires — until the operator approves the row from the inbox.',
    schema: delegateSubtaskSchema,
    async execute(args, ctx) {
      checkAborted(ctx);
      const planner = plannerOf(deps);
      const tracker = trackerOf(deps);

      // Build the assignee chain: primary, then fallbacks.
      const chain: string[] = [args.assigneeId, ...(args.fallbackAssigneeIds ?? [])];
      let chosenId: string | null = null;
      let chosenName = '';
      let attempts = 0;
      let fallbackUsed = false;

      for (const candidateId of chain) {
        attempts += 1;
        const candidate = deps.employeesRepo.getById(candidateId);
        if (!candidate || candidate.companyId !== deps.companyId) {
          continue;
        }
        if (candidate.isSystem) continue;
        if (candidate.status === 'archived' || candidate.status === 'fired') continue;
        // Conflict signal: candidate is in a meeting OR over the load cap.
        const open = deps.workload.openTicketCount(candidate.id);
        if (open >= planner.loadDenominator * 2) {
          // Hard over-cap — skip without recording as a plan-level failure.
          continue;
        }
        if (deps.workload.inMeeting(candidate.id)) {
          // Soft conflict — accept the next fallback if any, otherwise queue here.
          if (candidateId !== chain[chain.length - 1]) continue;
        }
        // Someone without a working provider would hold the ticket and never work on it.
        if (!(await deps.orchestrator.canResolveProvider(candidate.id))) continue;
        chosenId = candidate.id;
        chosenName = candidate.name;
        if (chosenId !== args.assigneeId) fallbackUsed = true;
        break;
      }

      if (chosenId === null) {
        // All candidates exhausted — record a plan-level failure and possibly escalate.
        const failures = tracker.recordFailure(args.planId);
        if (failures >= planner.escalationThreshold) {
          // Escalate to the primary assignee's manager (best-effort lookup; the org-edges
          // table is not in T2 scope, so we fall back to the actor as the escalation target).
          try {
            deps.bus.emit({
              type: 'task.escalated' satisfies EventType,
              companyId: deps.companyId,
              actorId: deps.actorId,
              actorKind: deps.actorKind ?? 'agent',
              payload: {
                planId: args.planId,
                originalAssigneeId: args.assigneeId,
                escalatedTo: deps.actorId,
                reason: `Failed to delegate after ${failures} consecutive attempts.`,
              },
            });
          } catch {
            // non-fatal
          }
        }
        return {
          error: 'no_eligible_assignee',
          reason: `Primary assignee "${args.assigneeId}" and ${args.fallbackAssigneeIds?.length ?? 0} fallback(s) are unavailable.`,
        };
      }

      // C4 (audit 2026-05-07) — compute the four-component score
      // breakdown for the chosen candidate so the audit log can answer
      // "WHY this assignee?" without re-running the deterministic
      // scorer. The breakdown is captured into both the
      // `pending_delegations` row and the `task.delegation_pending`
      // event payload.
      // chosenId was selected from the scored candidate list, which the scorer
      // enforces is non-empty and lookup-by-id consistent — a null lookup here
      // is a scorer invariant violation, not a normal control path, so fail loud.
      const chosenEmployee = deps.employeesRepo.getById(chosenId);
      if (!chosenEmployee) {
        throw new Error(
          `delegate_subtask: scored candidate "${chosenId}" not found in employees repo (scorer invariant violation)`,
        );
      }
      const chosenHint: SubtaskHint = {
        title: args.subtaskTitle,
        type: args.subtaskType ?? deriveSubtaskType(args.subtaskTitle),
      };
      const { score: assigneeScore, breakdown: scoreBreakdown } = scoreEmployeeWithBreakdown(
        {
          id: chosenEmployee.id,
          name: chosenEmployee.name,
          title: chosenEmployee.title,
          level: chosenEmployee.level,
          status: chosenEmployee.status,
          isSystem: chosenEmployee.isSystem,
          capabilities: capabilitiesForEmployee(deps, chosenEmployee),
        },
        chosenHint,
        {
          openTicketCount: deps.workload.openTicketCount(chosenEmployee.id),
          inMeeting: deps.workload.inMeeting(chosenEmployee.id),
          avgCompletionMs: deps.workload.avgCompletionMs(
            chosenEmployee.id,
            chosenHint.type ?? 'implement',
          ),
          loadDenominator: planner.loadDenominator,
          pastPerformanceCeilingMs: planner.pastPerformanceCeilingMs,
        },
      );

      // The run can have been stopped while the providers were looked up.
      checkAborted(ctx);

      // Only a request. The approval inbox creates the ticket, and starts the
      // work, once a person approves it.
      const pendingDelegationId = deps.pendingDelegationsRepo.create({
        companyId: deps.companyId,
        planId: args.planId,
        subtaskTitle: args.subtaskTitle,
        description: args.description ?? '',
        priority: args.priority ?? 'medium',
        assigneeId: chosenId,
        assigneeName: chosenName,
        parentProjectId: args.parentProjectId ?? null,
        subtaskType: args.subtaskType ?? null,
        fallbackUsed,
        attemptCount: attempts,
        score: assigneeScore,
        roleFit: scoreBreakdown.roleFit,
        loadRatio: scoreBreakdown.load,
        availability: scoreBreakdown.availability,
        pastPerformance: scoreBreakdown.pastPerformance,
        reporterId: deps.actorId,
        reporterKind: deps.actorKind ?? 'agent',
        now: deps.now?.(),
      });

      // Emit the pending event with the score breakdown the audit
      // explicitly called out as missing from `task.delegated`. The
      // materialized `task.delegated` event (emitted later by
      // approval-inbox-service on approve) carries the same breakdown.
      try {
        deps.bus.emit({
          type: 'task.delegation_pending' satisfies EventType,
          companyId: deps.companyId,
          actorId: deps.actorId,
          actorKind: deps.actorKind ?? 'agent',
          payload: {
            pendingDelegationId,
            planId: args.planId,
            subtaskTitle: args.subtaskTitle,
            assigneeId: chosenId,
            assigneeName: chosenName,
            parentProjectId: args.parentProjectId ?? null,
            priority: args.priority ?? 'medium',
            fallbackUsed,
            attemptCount: attempts,
            scoreBreakdown,
            assigneeScore,
          },
        });
      } catch {
        // Bus emit failures are non-fatal — the pending row is the SoT.
      }

      return {
        pendingDelegationId,
        assigneeId: chosenId,
        assigneeName: chosenName,
        status: 'pending_approval',
        fallbackUsed,
        attemptCount: attempts,
        assigneeScore,
        scoreBreakdown,
      };
    },
  };
}
