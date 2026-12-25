import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(join(here, file), 'utf8');

/** Hooks of the budget, routine and runtime tabs. The retired-composition guard is in autonomy-cluster-sweep. */
const HOOKS: Record<string, readonly string[]> = {
  'runtime-profiles-panel.tsx': [
    'data-runtime-profiles-panel=""',
    'data-runtime-profile-card={profile.id}',
  ],
  'runtime-profile-detail.tsx': [
    'data-runtime-adapter-diagnostics={profile.id}',
    'data-runtime-validation-result={profile.id}',
  ],
  'runtime-bindings-panel.tsx': ['data-runtime-employee-binding={employee.id}'],
  'runtime-operations-panel.tsx': [
    'data-runtime-operations-panel=""',
    'data-runtime-session={session.id}',
    'data-runtime-checkout={checkout.id}',
  ],
  'routines-panel.tsx': ['data-routines-panel=""', 'data-routine-card={routine.id}'],
  'routine-runs.tsx': ['data-routine-run={run.id}'],
  'budgets-panel.tsx': [
    'data-budgets-panel=""',
    'data-budget-policy={policy.id}',
    'data-budget-ledger={entry.id}',
    'data-budget-approval={item.id}',
  ],
};

describe('autonomy budget, routine and runtime panels', () => {
  it.each(Object.entries(HOOKS))('%s keeps its hooks', (file, hooks) => {
    const src = read(file);
    expect(src).toContain("from '@/components/console/index.js'");
    for (const hook of hooks) expect(src).toContain(hook);
  });
});
