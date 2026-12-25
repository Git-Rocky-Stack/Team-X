/**
 * Turns the analyzer's model reply into insights worth keeping: parse, rank by the person's
 * weights, cap.
 */

import type {
  CopilotCategory,
  CopilotCategoryWeights,
  CopilotSeverity,
} from '@team-x/shared-types';
import { z } from 'zod';

import { COPILOT_CATEGORIES, COPILOT_SEVERITIES } from '../db/repos/copilot-insights.js';

const DRAFT_CATEGORY_ENUM = z.enum(
  COPILOT_CATEGORIES as readonly [CopilotCategory, ...CopilotCategory[]],
);

const DRAFT_SEVERITY_ENUM = z.enum(
  COPILOT_SEVERITIES as readonly [CopilotSeverity, ...CopilotSeverity[]],
);

export const InsightDraftSchema = z.object({
  category: DRAFT_CATEGORY_ENUM,
  severity: DRAFT_SEVERITY_ENUM,
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(2000),
  relatedEntities: z
    .object({
      employeeIds: z.array(z.string()).optional(),
      ticketIds: z.array(z.string()).optional(),
      projectIds: z.array(z.string()).optional(),
      goalIds: z.array(z.string()).optional(),
      meetingIds: z.array(z.string()).optional(),
    })
    .optional(),
  expiresInHours: z.number().optional(),
  actionSuggestion: z.string().optional(),
  actionIntent: z.string().optional(),
});

const InsightDraftsSchema = z.array(InsightDraftSchema);

export type InsightDraft = z.infer<typeof InsightDraftSchema>;

const MAX_EXPIRES_IN_HOURS = 168;

const MIN_EXPIRES_IN_HOURS = 1;

const MAX_WEIGHTED_DRAFTS_PER_TICK = 5;

/**
 * H13 (audit 2026-05-07): per-tick ceiling on `critical`-severity
 * insights. Without this, the model can emit 5 critical drafts per
 * cycle and every one lands as critical (the existing
 * MAX_WEIGHTED_DRAFTS_PER_TICK caps total drafts, not per-severity,
 * and default category weights of 1.0 mean weight-based filtering is
 * a no-op). Two is the operator-facing alert-fatigue budget: more
 * than two simultaneous "critical" cards turns the affordance into
 * noise and trains the user to dismiss without reading. Drafts beyond
 * the ceiling are downgraded to `warning` rather than dropped — the
 * model's intent that something is unusual is preserved, only its
 * priority is bounded.
 */
export const MAX_CRITICAL_DRAFTS_PER_TICK = 2;

const SEVERITY_BASE_SCORE: Record<CopilotSeverity, number> = {
  critical: 1,
  warning: 0.7,
  info: 0.4,
};

/**
 * H13 (audit 2026-05-07): apply the per-tick critical ceiling.
 * Iterates drafts in the model's emitted order so the FIRST `max`
 * critical drafts retain their severity (model's stated priority
 * respected), and any subsequent critical drafts get downgraded to
 * `warning`. All non-critical drafts pass through untouched.
 *
 * Returns telemetry alongside the rewritten draft array so callers
 * can persist `criticalProposed` and `criticalDowngraded` onto the
 * tick's `runs` row + `copilot.analyzed` payload — making over-eager
 * model behavior visible to ops without silently swallowing it.
 *
 * Pure / hoisted / dependency-free → trivially unit-testable.
 */
export function applyCriticalCeiling(
  drafts: readonly InsightDraft[],
  max: number = MAX_CRITICAL_DRAFTS_PER_TICK,
): { drafts: InsightDraft[]; criticalProposed: number; criticalDowngraded: number } {
  let criticalProposed = 0;
  let criticalDowngraded = 0;
  let criticalSeen = 0;
  const result: InsightDraft[] = drafts.map((draft) => {
    if (draft.severity !== 'critical') return draft;
    criticalProposed += 1;
    if (criticalSeen < max) {
      criticalSeen += 1;
      return draft;
    }
    criticalDowngraded += 1;
    return { ...draft, severity: 'warning' };
  });
  return { drafts: result, criticalProposed, criticalDowngraded };
}

export function weightInsightDrafts(
  drafts: readonly InsightDraft[],
  weights: CopilotCategoryWeights,
): InsightDraft[] {
  return drafts
    .map((draft, index) => ({
      draft,
      index,
      score: (SEVERITY_BASE_SCORE[draft.severity] ?? 0) * (weights[draft.category] ?? 1),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, MAX_WEIGHTED_DRAFTS_PER_TICK)
    .map((item) => item.draft);
}

/**
 * Strip a bare JSON array out of potentially noisy model output. The
 * analyzer prompt insists on raw JSON, but local models sometimes
 * wrap the array in ```json fences or lead with a "Sure, here is…"
 * preamble. Scans for the first `[` and the matching final `]` via
 * brace-depth counting. Returns `null` when no array is found.
 */
function extractJsonArray(text: string): string | null {
  const start = text.indexOf('[');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * Parse raw LLM text into a validated `InsightDraft[]`. Returns `null`
 * when the text is malformed — driving the one-shot nudge retry path
 * in the tick runner.
 */
export function parseDrafts(text: string): InsightDraft[] | null {
  const slice = extractJsonArray(text);
  if (slice === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(slice);
  } catch {
    return null;
  }
  const parsed = InsightDraftsSchema.safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data;
}

export function clampExpiresInHours(hours: number | undefined): number {
  if (typeof hours !== 'number' || !Number.isFinite(hours)) return 24;
  if (hours < MIN_EXPIRES_IN_HOURS) return MIN_EXPIRES_IN_HOURS;
  if (hours > MAX_EXPIRES_IN_HOURS) return MAX_EXPIRES_IN_HOURS;
  return Math.floor(hours);
}
