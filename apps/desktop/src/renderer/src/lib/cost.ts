import type { CostStatus } from '@team-x/shared-types';

import { formatUsd, plural } from './format.js';

/** Models a note names before it counts the rest. */
const NAMED = 3;

/** What a run cost. Without a price it is stored as 0, which is not the same as free. */
export function formatCost(amountUsd: string | number, status: CostStatus): string {
  const amount = formatUsd(amountUsd);
  // Some requests of a run can have a price while others have none.
  if (status === 'unknown') return Number(amountUsd) > 0 ? `At least ${amount}` : 'No price';
  return status === 'estimated' ? `About ${amount}` : amount;
}

/** A total, saying so when runs without a price are missing from it. */
export function formatSpend(amountUsd: number, unpricedRuns: number): string {
  return formatCost(amountUsd, unpricedRuns === 0 ? 'known' : 'unknown');
}

function listModels(models: readonly string[]): string {
  const rest = models.length - NAMED;
  if (rest > 0) return `${models.slice(0, NAMED).join(', ')} and ${rest} more`;
  return models.join(', ').replace(/, ([^,]*)$/, ' and $1');
}

function noPriceFor(runs: number, models: readonly string[]): string {
  const owner = runs === 1 ? 'its model' : 'their models';
  return `because Team-X has no price for ${models.length > 0 ? listModels(models) : owner}.`;
}

/** What a total leaves out, or null when it is complete. Such a run may have a price for some of its requests. */
export function unpricedNote(runs: number, models: readonly string[] = []): string | null {
  if (runs === 0) return null;
  return `The cost of ${plural(runs, 'run')} is not fully included, ${noPriceFor(runs, models)}`;
}

/** What a spending cap cannot hold back, or null when it counts everything. */
export function uncappedNote(runs: number, models: readonly string[]): string | null {
  if (runs === 0) return null;
  return `This cap cannot fully count ${plural(runs, 'run')}, ${noPriceFor(runs, models)}`;
}
