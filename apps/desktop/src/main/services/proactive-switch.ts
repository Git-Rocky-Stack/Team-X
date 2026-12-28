/** Whether a workspace may start work on its own: goal breakdown and Scan for Work. */

import { parseRecord } from '../db/json-columns.js';

export interface ProactiveSwitchDeps {
  settingsRepo: { getProactive(): { enabled: boolean } };
  companiesRepo: { getById(id: string): { settingsJson: string } | null };
}

/** The switch for every workspace is on, and this one has not opted out. */
export function isProactiveEnabled(
  { settingsRepo, companiesRepo }: ProactiveSwitchDeps,
  companyId: string,
): boolean {
  if (!settingsRepo.getProactive().enabled) return false;
  const company = companiesRepo.getById(companyId);
  return !company || parseRecord(company.settingsJson)?.proactiveEnabled !== false;
}
