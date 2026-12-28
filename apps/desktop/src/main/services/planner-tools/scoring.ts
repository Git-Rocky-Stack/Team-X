/**
 * Who fits a subtask best. Pure arithmetic: the same employee, subtask and
 * workload always give the same score, without a model call.
 */

import { type Capability, normalizeLevel } from '@team-x/shared-types';

import { PLANNER_DEFAULTS } from './deps.js';

/** Complexity bucket for a proposed subtask. T-shirt sizes per §7.2. */
export const SUBTASK_COMPLEXITIES = ['S', 'M', 'L'] as const;

export type SubtaskComplexity = (typeof SUBTASK_COMPLEXITIES)[number];

/**
 * Workload scoring weights — locked by Phase 5 design doc §7.4 and
 * Decision Record D7. Sum is exactly 1.0; each weight is a
 * float-precise multiple of 0.1 so determinism holds across platforms.
 *
 * Order matters for `scoreEmployee` — the formula is:
 *   score = w1·role_fit
 *         + w2·(1 - load_ratio)
 *         + w3·availability
 *         + w4·past_performance
 */
export const SCORING_WEIGHTS = Object.freeze({
  /** Weight for role-fit alignment of subtask hints to employee title/level. */
  roleFit: 0.4,
  /** Weight for inverse load (1 - openTickets/cap), so emptier inboxes score higher. */
  loadRatio: 0.3,
  /** Weight for availability (1 if not in meeting, 0 if in meeting). */
  availability: 0.2,
  /** Weight for past performance (faster average completion → higher). */
  pastPerformance: 0.1,
} as const);

/** Subtask hint passed to `scoreEmployee` — narrow shape, no full plan. */
export interface SubtaskHint {
  /** Free-text title — used for keyword matching against employee title. */
  readonly title: string;
  /**
   * Optional explicit type hint (e.g., `'design'`, `'review'`, `'test'`,
   * `'deploy'`, `'implement'`, `'document'`). When omitted, derived from
   * the title via the same keyword table.
   */
  readonly type?: string;
  /** Estimated complexity — informs role-fit weighting for senior roles. */
  readonly complexity?: SubtaskComplexity;
  /** Capability hints emitted by decomposition outputs when available. */
  readonly requiredCapabilities?: readonly Capability[];
}

/** Cheap projection of an employee row used by the scorer. */
export interface ScorerEmployee {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly level: string;
  readonly status: string;
  readonly isSystem: boolean;
  readonly capabilities?: readonly Capability[];
}

/** Per-call scoring context — pure, deterministic, repo-callback-free. */
export interface ScoringContext {
  /** Open-ticket count for the candidate (caller pre-fetches). */
  readonly openTicketCount: number;
  /** Whether the candidate is currently in a meeting. */
  readonly inMeeting: boolean;
  /**
   * Average ticket-completion time in milliseconds, or `null` when no
   * historical data exists. `null` defaults the past-performance term to
   * 0.5 (neutral) so new hires aren't penalised.
   */
  readonly avgCompletionMs: number | null;
  /** Optional override for the load denominator (defaults to PLANNER_DEFAULTS). */
  readonly loadDenominator?: number;
  /** Optional override for the past-performance ceiling. */
  readonly pastPerformanceCeilingMs?: number;
}

/** Subtask-type → list of title keywords that score role-fit. */
const TITLE_KEYWORDS: Record<string, readonly string[]> = Object.freeze({
  design: ['design', 'designer', 'product', 'architect'],
  review: ['lead', 'manager', 'principal', 'reviewer', 'qa'],
  implement: ['engineer', 'developer', 'engineer', 'sde', 'swe'],
  test: ['qa', 'sdet', 'test', 'quality'],
  document: ['writer', 'documentation', 'pm', 'analyst'],
  deploy: ['devops', 'sre', 'platform', 'ops', 'release'],
  research: ['research', 'data', 'analyst', 'scientist'],
});

/** Default per-level role-fit when no keyword match is found. Senior roles
 *  retain a partial fit so they remain candidates for hard-to-classify
 *  subtasks; ICs without keyword match fall to baseline.
 */
const LEVEL_BASELINE_FIT: Record<string, number> = Object.freeze({
  officer: 0.55,
  'senior-management': 0.55,
  management: 0.55,
  supervisor: 0.5,
  lead: 0.5,
  ic: 0.45,
  system: 0.0,
});

/**
 * Derive a `subtask.type` from a free-text title when the caller didn't
 * supply one. Picks the first matching keyword bucket; falls back to
 * `'implement'` for anything that doesn't match — implementation is the
 * default majority case for ticket work in Team-X.
 */
export function deriveSubtaskType(title: string): string {
  const lower = title.toLowerCase();
  for (const [type, keywords] of Object.entries(TITLE_KEYWORDS)) {
    for (const kw of keywords) {
      if (lower.includes(kw)) return type;
    }
  }
  return 'implement';
}

/**
 * Compute the M32 keyword role-fit score. Kept as the fallback for legacy
 * decomposition outputs that do not provide required capability hints.
 */
function computeKeywordRoleFit(employee: ScorerEmployee, subtask: SubtaskHint): number {
  const type = subtask.type ?? deriveSubtaskType(subtask.title);
  const keywords = TITLE_KEYWORDS[type] ?? [];
  const titleLower = employee.title.toLowerCase();
  let hits = 0;
  for (const kw of keywords) {
    if (titleLower.includes(kw)) hits += 1;
  }
  const baseline = LEVEL_BASELINE_FIT[normalizeLevel(employee.level)] ?? 0.4;
  if (hits === 0) return baseline;
  // First hit yields baseline + 0.35; each additional hit adds 0.1, capped at 1.0.
  const bonus = Math.min(0.35 + 0.1 * (hits - 1), 1.0 - baseline);
  return clamp01(baseline + bonus);
}

function computeCapabilityRoleFit(
  employeeCapabilities: readonly Capability[],
  requiredCapabilities: readonly Capability[],
): number {
  if (employeeCapabilities.length === 0 || requiredCapabilities.length === 0) return 0;

  const employeeSet = new Set(employeeCapabilities);
  const requiredSet = new Set(requiredCapabilities);
  let intersection = 0;

  for (const capability of requiredSet) {
    if (employeeSet.has(capability)) intersection += 1;
  }

  const union = new Set([...employeeSet, ...requiredSet]).size;
  return union === 0 ? 0 : clamp01(intersection / union);
}

/**
 * Compute a deterministic role-fit score in `[0, 1]` for an employee
 * against a subtask hint. Pure — no DB reads, no clock, no randomness.
 */
export function computeRoleFit(employee: ScorerEmployee, subtask: SubtaskHint): number {
  if (employee.isSystem) return 0;

  const requiredCapabilities = subtask.requiredCapabilities ?? [];
  if (requiredCapabilities.length > 0) {
    return computeCapabilityRoleFit(employee.capabilities ?? [], requiredCapabilities);
  }

  return computeKeywordRoleFit(employee, subtask);
}

/**
 * Compute the workload-aware suitability score for `employee` against
 * `subtask`. Returns a number in `[0, 1]`. Pure: identical inputs always
 * produce identical outputs — the M32 acceptance criterion includes a
 * 10-case round-trip test asserting exactly this.
 *
 * Formula (Phase 5 §7.4 + Decision Record D7):
 *
 *   score = 0.4 · role_fit
 *         + 0.3 · (1 - load_ratio)
 *         + 0.2 · availability
 *         + 0.1 · past_performance
 *
 *   role_fit         ← computeRoleFit(employee, subtask)
 *   load_ratio       ← min(openTickets / loadDenominator, 1)
 *   availability     ← 1 if not in meeting else 0
 *   past_performance ← 1 - clamp(avgCompletionMs / ceiling, 0, 1)
 *                       (or 0.5 when no historical data)
 *
 * System-agent and any non-active employee score 0 — they are not eligible
 * for delegation regardless of any positive workload signal.
 */
export function scoreEmployee(
  employee: ScorerEmployee,
  subtask: SubtaskHint,
  ctx: ScoringContext,
): number {
  return scoreEmployeeWithBreakdown(employee, subtask, ctx).score;
}

/**
 * Per-component score breakdown — the same four numbers folded into
 * `scoreEmployee`'s scalar return, surfaced individually for delegation
 * audit trails (C4 — audit 2026-05-07). All four are in `[0, 1]`.
 *
 * Naming matches the audit's exact callout (`role_fit`, `load`,
 * `availability`, `past_performance`). The `load` value is the
 * load-RATIO term (lower is better); the audit doc uses the term "load"
 * to describe this ratio, so we surface it under that name here.
 */
export interface ScoreBreakdown {
  /** Capability + role-spec match (0..1, higher = better match). */
  readonly roleFit: number;
  /** Open-ticket load ratio (0..1, lower = lighter desk = healthier). */
  readonly load: number;
  /** Meeting / availability (0 = in meeting, 1 = free). */
  readonly availability: number;
  /** Historical-completion-time component (0..1, higher = faster). */
  readonly pastPerformance: number;
}

/**
 * Like `scoreEmployee`, but additionally returns the four-component
 * breakdown that flows into the final scalar. Used by `delegate_subtask`
 * to populate the audit-event payload + the `pending_delegations` row
 * with the exact components the audit explicitly called out as missing.
 *
 * Pure (no I/O), deterministic (same inputs → same outputs), and
 * algorithmically identical to `scoreEmployee` — this is just the
 * before-clamp tuple alongside the post-clamp scalar.
 */
export function scoreEmployeeWithBreakdown(
  employee: ScorerEmployee,
  subtask: SubtaskHint,
  ctx: ScoringContext,
): { score: number; breakdown: ScoreBreakdown } {
  if (employee.isSystem || employee.status === 'archived' || employee.status === 'fired') {
    return {
      score: 0,
      breakdown: { roleFit: 0, load: 1, availability: 0, pastPerformance: 0 },
    };
  }

  const roleFit = computeRoleFit(employee, subtask);

  const denom = ctx.loadDenominator ?? PLANNER_DEFAULTS.loadDenominator;
  const loadRatio = denom <= 0 ? 1 : clamp01(ctx.openTicketCount / denom);

  const availability = ctx.inMeeting ? 0 : 1;

  let pastPerformance: number;
  if (ctx.avgCompletionMs === null) {
    pastPerformance = 0.5;
  } else {
    const ceiling = ctx.pastPerformanceCeilingMs ?? PLANNER_DEFAULTS.pastPerformanceCeilingMs;
    pastPerformance = ceiling <= 0 ? 0.5 : 1 - clamp01(ctx.avgCompletionMs / ceiling);
  }

  const score = clamp01(
    SCORING_WEIGHTS.roleFit * roleFit +
      SCORING_WEIGHTS.loadRatio * (1 - loadRatio) +
      SCORING_WEIGHTS.availability * availability +
      SCORING_WEIGHTS.pastPerformance * pastPerformance,
  );

  return {
    score,
    breakdown: { roleFit, load: loadRatio, availability, pastPerformance },
  };
}

export function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}
