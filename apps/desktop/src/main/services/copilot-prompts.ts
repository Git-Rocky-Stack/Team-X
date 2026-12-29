/**
 * What the analyzer tells the model: the recent events, the insights that already stand, the
 * task.
 */

import type { CopilotCategory, DashboardEvent } from '@team-x/shared-types';

import type { CopilotInsightRow } from '../db/repos/copilot-insights.js';

import { suggestedActionGuide } from './copilot-drafts.js';

const MAX_EVENT_SUMMARY_CHARS = 2000;

/**
 * One line per event, oldest first. When they do not fit in
 * `MAX_EVENT_SUMMARY_CHARS` the oldest are left out, because the analyzer is
 * asked about what just happened. Exported for tests.
 */
export function summarizeEventWindow(events: readonly DashboardEvent[]): string {
  if (events.length === 0) return '(no recent events)';
  const lines = events.map(
    (e) => `- [${e.type}] actor=${e.actorKind}:${e.actorId} at=${e.createdAt}`,
  );
  const body = lines.join('\n');
  if (body.length <= MAX_EVENT_SUMMARY_CHARS) return body;

  const marker = '(older events left out)';
  const kept: string[] = [];
  let size = marker.length;
  for (const line of lines.reverse()) {
    size += line.length + 1;
    if (size > MAX_EVENT_SUMMARY_CHARS) break;
    kept.unshift(line);
  }
  return [marker, ...kept].join('\n');
}

/**
 * Deterministic summary of the active insights the analyzer should NOT
 * re-propose. Fed into the prompt as the "already-surfaced" list so the
 * LLM doesn't waste tokens redundantly restating what the user has
 * already seen (dedup still catches duplicates, but this saves tokens).
 */
function summarizeActiveInsights(rows: readonly CopilotInsightRow[]): string {
  if (rows.length === 0) return '(no active insights)';
  return rows
    .slice(0, 20)
    .map((r) => `- [${r.category}/${r.severity}] ${r.title}`)
    .join('\n');
}

/**
 * Build the analyzer's LLM prompt. Pure function — deterministic in
 * `events`, `activeInsights`, `companyContext`, `categories`. Kept
 * ≤2000 tokens in normal operation (event-summary truncation enforces
 * the cap). Exported for the T4 determinism tests.
 */
export function buildAnalysisPrompt(args: {
  events: readonly DashboardEvent[];
  activeInsights: readonly CopilotInsightRow[];
  companyContext: { name: string };
  categories: readonly CopilotCategory[];
}): { system: string; user: string } {
  const allowedCategories = args.categories.length
    ? args.categories.join(', ')
    : 'operational, cost, org, workflow, anomaly';
  const system = `You are the Copilot analyzer for an autonomous AI-agent company. Your job is to turn recent events into a small number of actionable, proactive insights for the human CEO. You output ONLY a JSON array of insight drafts — no prose, no markdown fences, no explanation.

Each draft MUST have:
  - category: one of [${allowedCategories}]
  - severity: one of [critical, warning, info]
  - title: ≤200 chars, specific and scannable
  - body: ≤2000 chars, grounded in the events, citing numbers
  - expiresInHours: optional integer in [1, 168]; defaults to 24
  - actionSuggestion: optional, ≤200 chars, what the CEO could do about it
  - actionIntent: optional, turns actionSuggestion into a button. Use it only with an action from this list, and only when you can write every required text:
${suggestedActionGuide()}
  - actionEntities: optional object with the texts of that action, e.g. {"title": "Renew the certificate"}. Never put an id in it.

Do not propose insights that duplicate the "already-active" list. Be terse — quality over quantity. Return [] if nothing new is worth surfacing. Output MUST be valid JSON starting with [ and ending with ].`;
  const user = `Company: ${args.companyContext.name}

Allowed categories: ${allowedCategories}

Already-active insights (do not re-propose):
${summarizeActiveInsights(args.activeInsights)}

Recent events (oldest first):
${summarizeEventWindow(args.events)}

Return the JSON array now.`;
  return { system, user };
}

/**
 * Build the structured nudge prompt appended on malformed first-attempt
 * output. Concise — short messages bias local models back to JSON faster.
 */
export function buildNudgePrompt(
  original: { system: string; user: string },
  raw: string,
): {
  system: string;
  user: string;
} {
  return {
    system: original.system,
    user: `${original.user}

The previous response was NOT valid JSON matching the required schema. Return ONLY a JSON array conforming to the schema. No prose. No fences.

Previous response (truncated): ${raw.slice(0, 400)}`,
  };
}
