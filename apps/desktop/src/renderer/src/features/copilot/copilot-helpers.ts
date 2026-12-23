import type { CopilotCategory, CopilotInsight, CopilotSeverity } from '@team-x/shared-types';

/** Lower is shown first. */
export const SEVERITY_RANK: Record<CopilotSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/** Most severe first, newest first within a severity. Copies, so a cached array is never reordered. */
export function sortBySeverity<T extends Pick<CopilotInsight, 'severity' | 'createdAt'>>(
  insights: readonly T[],
): T[] {
  return [...insights].sort((a, b) => {
    const rankDelta = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (rankDelta !== 0) return rankDelta;
    return b.createdAt - a.createdAt;
  });
}

/**
 * Entities travel as a JSON string. `command.execute` accepts only string
 * values, so anything malformed or of another type is left out.
 */
export function parseActionEntities(raw: string | null): Record<string, string> {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof value === 'string') {
      out[key] = value;
    }
  }
  return out;
}

/** Insights the dashboard shows; the rest are in the drawer. */
export const DASHBOARD_CAP = 3;

export function pickDashboardTopN<T>(
  sorted: readonly T[],
  cap: number = DASHBOARD_CAP,
): { topN: T[]; hasMore: boolean; total: number } {
  const total = sorted.length;
  return {
    topN: sorted.slice(0, cap),
    hasMore: total > cap,
    total,
  };
}

export const COPILOT_CATEGORY_LABEL: Record<CopilotCategory, string> = {
  operational: 'Operational',
  cost: 'Cost',
  org: 'Org',
  workflow: 'Workflow',
  anomaly: 'Anomaly',
};

export function formatCopilotWeightLabel(weight: number): string {
  return `${weight.toFixed(1)}x`;
}

export function formatFeedbackSuggestionPrompt(suggestion: {
  category: CopilotCategory;
  suggestedWeight: number;
}): string {
  return `Reduce ${COPILOT_CATEGORY_LABEL[suggestion.category]} insights to ${formatCopilotWeightLabel(
    suggestion.suggestedWeight,
  )}?`;
}
