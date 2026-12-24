import type { Tool } from '@team-x/intelligence';
import type { EventType } from '@team-x/shared-types';
import { z } from 'zod';

import { type AgenticToolsWriteDeps, checkAborted, plannerOf, trackerOf } from './deps.js';

/** Result envelope for `review_deliverable`. */
export interface ReviewResult {
  readonly ticketId: string;
  readonly outcome: 'approved' | 'changes_requested' | 'rejected';
  readonly summary: string;
  readonly escalated: boolean;
  /** True when the verdict sent the ticket back to `open`. */
  readonly reopened: boolean;
}

const reviewDeliverableSchema = z
  .object({
    ticketId: z.string().min(1),
    action: z.enum(['approve', 'request_changes', 'reject']),
    comment: z.string().trim().max(8000).optional(),
    /** Optional plan-id linkage for escalation accounting. */
    planId: z.string().min(1).optional(),
  })
  .strict();

type ReviewArgs = z.infer<typeof reviewDeliverableSchema>;

export function buildReviewDeliverableTool(
  deps: AgenticToolsWriteDeps,
): Tool<ReviewArgs, ReviewResult | { error: string; reason: string }> {
  return {
    name: 'review_deliverable',
    description:
      "Review a completed ticket's output. Required: `ticketId`, `action` " +
      '(approve|request_changes|reject). Optional: `comment` (free-text reason), ' +
      '`planId` (links the review to a decomposition for escalation accounting). ' +
      'The ticket must be in `done` status. `reject` reopens it, with the same ' +
      'assignee; `approve` and `request_changes` leave it done. Emits ' +
      '`review.requested` at start and `review.completed` at finish. On `reject`, ' +
      'when the linked plan has hit `planner_escalation_threshold` consecutive ' +
      'failures, also emits `task.escalated`. Returns ' +
      '`{ticketId, outcome, summary, escalated, reopened}`.',
    schema: reviewDeliverableSchema,
    async execute(args, ctx) {
      checkAborted(ctx);
      const planner = plannerOf(deps);
      const tracker = trackerOf(deps);
      const emit = (type: EventType, payload: unknown): void => {
        try {
          deps.bus.emit({
            type,
            companyId: deps.companyId,
            actorId: deps.actorId,
            actorKind: deps.actorKind ?? 'agent',
            payload,
          });
        } catch {
          // non-fatal
        }
      };

      const ticket = deps.ticketsRepo.getById(args.ticketId);
      if (!ticket || ticket.companyId !== deps.companyId) {
        return {
          error: 'ticket_not_found',
          reason: `Ticket "${args.ticketId}" does not exist in company "${deps.companyId}".`,
        };
      }
      if (ticket.status !== 'done') {
        return {
          error: 'ticket_not_done',
          reason: `Ticket "${args.ticketId}" is in status "${ticket.status}", not "done". Reviews require a completed ticket.`,
        };
      }

      // Emit the requested-event up front so the renderer can render a "review pending"
      // step card before the inner provider call returns.
      emit('review.requested', {
        ticketId: args.ticketId,
        reviewerId: deps.actorId,
        planId: args.planId ?? null,
      });

      // Inner provider call — short, structured. The model returns a single-line
      // summary the loop transcript can quote; the actual outcome was decided by
      // the caller via `args.action` so the model never overrides intent.
      const system =
        'You are a Code/Deliverable Reviewer. Given a ticket title, description, ' +
        "and the reviewer's decision, return a one-paragraph summary explaining " +
        'the decision in plain language. Output text only — no JSON, no markdown.';
      const userPrompt = [
        `Ticket title: ${ticket.title}`,
        `Ticket description: ${ticket.description ?? ''}`,
        `Reviewer decision: ${args.action}`,
        args.comment ? `Reviewer comment: ${args.comment}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const provider = await deps.providerComplete({
        system,
        messages: [{ role: 'user', content: userPrompt }],
        signal: ctx.signal,
      });
      checkAborted(ctx);

      const summary = provider.text.trim().slice(0, 2000);

      const outcomeMap = {
        approve: 'approved',
        request_changes: 'changes_requested',
        reject: 'rejected',
      } as const;
      const outcome = outcomeMap[args.action];

      // The summary took a model call: reopen only what is still finished.
      const reopened =
        args.action === 'reject' && deps.ticketsRepo.getById(args.ticketId)?.status === 'done';
      if (reopened) deps.ticketsRepo.reopen(args.ticketId);

      let escalated = false;
      if (args.action === 'reject' && args.planId !== undefined) {
        const failures = tracker.recordFailure(args.planId);
        if (failures >= planner.escalationThreshold) {
          escalated = true;
          emit('task.escalated', {
            planId: args.planId,
            ticketId: args.ticketId,
            escalatedTo: deps.actorId,
            reason: `Review rejected; ${failures} consecutive failures on plan.`,
          });
        }
      }

      emit('review.completed', {
        ticketId: args.ticketId,
        reviewerId: deps.actorId,
        outcome,
        summary,
        planId: args.planId ?? null,
        escalated,
      });
      if (reopened) {
        emit('ticket.reopened', {
          ticketId: args.ticketId,
          companyId: deps.companyId,
          reopenedAt: deps.now?.() ?? Date.now(),
        });
      }

      return {
        ticketId: args.ticketId,
        outcome,
        summary,
        escalated,
        reopened,
      };
    },
  };
}
