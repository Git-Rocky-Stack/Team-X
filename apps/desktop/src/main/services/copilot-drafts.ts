/**
 * Turns the analyzer's model reply into insights worth keeping: parse, rank by the person's
 * weights, cap, and keep an action only when it can run.
 */

import { HIDDEN_CHARACTERS, type IntentName } from '@team-x/intelligence';
import type {
  CopilotCategory,
  CopilotCategoryWeights,
  CopilotSeverity,
} from '@team-x/shared-types';
import { z } from 'zod';

import { COPILOT_CATEGORIES, COPILOT_SEVERITIES } from '../db/repos/copilot-insights.js';

import { missingRequiredEntity, ticketPriority } from './command-dispatch.js';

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
  expiresInHours: z.number().optional(),
  // An insight is worth keeping when its action makes no sense, so these never fail the reply.
  actionSuggestion: z.string().nullish().catch(null),
  actionIntent: z.string().nullish().catch(null),
  actionEntities: z.record(z.string(), z.unknown()).nullish().catch(null),
});

const InsightDraftsSchema = z.array(InsightDraftSchema);

export type InsightDraft = z.infer<typeof InsightDraftSchema>;

/** What fits on one line of a card. In `complex_request` the suggestion is the task, so it counts there too. */
const MAX_LINE_CHARS = 200;
const MAX_DESCRIPTION_CHARS = 1000;

/**
 * What a suggestion may start, with the texts it may fill in, as the model is told about them.
 * Nothing here needs an id, and nothing here ends, removes or holds up anything.
 */
const SUGGESTED_ACTIONS: ReadonlyMap<string, Record<string, string>> = new Map(
  Object.entries<Record<string, string>>({
    create_ticket: {
      title: 'required',
      description: 'optional',
      priority: 'optional, low, medium, high or critical',
    },
    create_project: { name: 'required', description: 'optional' },
    create_goal: { title: 'required', description: 'optional' },
    search_vault: { query: 'required, the words to look for' },
    show_view: {
      view: 'required, one of dashboard, org, projects, tickets, meetings, chat, files, telemetry, audit, autonomy, models, settings',
    },
    check_status: {},
    complex_request: {},
  } satisfies Partial<Record<IntentName, Record<string, string>>>),
);

/** The list of actions in the analyzer's prompt, one per line. */
export function suggestedActionGuide(): string {
  const lines = [...SUGGESTED_ACTIONS].map(([intent, fields]) => {
    const texts = Object.entries(fields).map(([field, rule]) => `${field} (${rule})`);
    return `      - ${intent}: ${texts.join('; ') || 'no texts'}`;
  });
  return `${lines.join('\n')}
    complex_request hands actionSuggestion to an agent as its task, word for word.
    A description has at most ${MAX_DESCRIPTION_CHARS} characters, every other text at most ${MAX_LINE_CHARS}.`;
}

const HIDDEN = new RegExp(`[${HIDDEN_CHARACTERS}]`, 'u');

/** A person confirms what the card shows, so a text with more in it than that cannot be confirmed. */
function hidesSomething(text: string): boolean {
  return HIDDEN.test(text.replace(/[\r\n\t]/g, ''));
}

export interface RunnableAction {
  intent: IntentName;
  entities: Record<string, string>;
}

/**
 * The action of an insight, or null when it could not run. What the model wrote is outside text: it
 * fills in only the texts listed above, whatever else it names is dropped, and a text that is too
 * long, or holds what the card cannot show, takes the action with it.
 */
export function runnableAction(draft: {
  actionSuggestion?: string | null;
  actionIntent?: string | null;
  actionEntities?: unknown;
}): RunnableAction | null {
  const suggestion = draft.actionSuggestion?.trim() ?? '';
  if (hidesSomething(draft.actionSuggestion ?? '')) return null;
  const fields = SUGGESTED_ACTIONS.get(draft.actionIntent ?? '');
  if (suggestion.length === 0 || fields === undefined) return null;
  const intent = draft.actionIntent as IntentName;
  if (intent === 'complex_request' && suggestion.length > MAX_LINE_CHARS) return null;

  const written = new Map(Object.entries(draft.actionEntities ?? {}));
  const entities: Record<string, string> = {};
  for (const field of Object.keys(fields)) {
    const value: unknown = written.get(field);
    if (typeof value !== 'string') continue;
    if (hidesSomething(value)) return null;
    if (value.trim().length === 0) continue;
    const isDescription = field === 'description';
    // The card shows a line without its line breaks, so that is how it is used.
    const text = isDescription ? value.trim() : value.trim().replace(/\s+/g, ' ');
    if (text.length > (isDescription ? MAX_DESCRIPTION_CHARS : MAX_LINE_CHARS)) return null;
    entities[field] = field === 'priority' ? ticketPriority(text) : text;
  }
  return missingRequiredEntity(intent, entities) === null ? { intent, entities } : null;
}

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
