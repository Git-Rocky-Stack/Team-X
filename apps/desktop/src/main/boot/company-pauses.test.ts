import type { DashboardEvent } from '@team-x/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type CompanyPausesDeps, startCompanyPauses } from './company-pauses.js';

describe('company pauses at boot', () => {
  const restoreCompanyPause = vi.fn();
  const reevaluateCompanyPause = vi.fn(async (_companyId: string) => undefined);
  let publish: (event: Partial<DashboardEvent>) => void;
  let today: Date;
  let handle: { stop(): void };

  function start(statuses: Record<string, string>, inMeeting: string[] = []): void {
    const companies = Object.entries(statuses).map(([id, status]) => ({ id, status }));
    const deps = {
      companiesRepo: { list: () => companies },
      meetingsRepo: { getActive: (id: string) => (inMeeting.includes(id) ? { id } : null) },
      bus: {
        subscribe: (listener: typeof publish) => {
          publish = listener;
          return () => {
            publish = () => undefined;
          };
        },
      },
      orchestrator: { restoreCompanyPause },
      budgets: { reevaluateCompanyPause },
      now: () => today,
    };
    handle = startCompanyPauses(deps as unknown as CompanyPausesDeps);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    today = new Date(2026, 3, 30, 23, 59);
  });

  afterEach(() => {
    handle.stop();
    vi.useRealTimers();
  });

  it('reads the reasons back and frees a workspace whose meeting is over', () => {
    start({ a: 'paused', b: 'meeting', c: 'meeting', d: 'budget-paused', e: 'archived' }, ['b']);
    expect(restoreCompanyPause.mock.calls).toEqual([
      ['a', ['person']],
      ['b', ['meeting']],
      ['c', []],
      ['d', ['budget']],
    ]);
    expect(reevaluateCompanyPause.mock.calls).toEqual([['a'], ['b'], ['c'], ['d']]);
  });

  it('looks at the budgets again when an approval is decided', () => {
    start({ a: 'running' });
    reevaluateCompanyPause.mockClear();
    const review = (approvalKind: string) =>
      publish({ type: 'approval.reviewed', companyId: 'a', payload: { approvalKind } });

    review('delegation-request');
    expect(reevaluateCompanyPause).not.toHaveBeenCalled();
    review('budget-exception');
    expect(reevaluateCompanyPause).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('finds out afresh why a restored workspace is paused', () => {
    start({ a: 'archived', b: 'archived' }, ['b']);
    expect(restoreCompanyPause).not.toHaveBeenCalled();

    publish({ type: 'company.restored', companyId: 'a' });
    publish({ type: 'company.restored', companyId: 'b' });

    expect(restoreCompanyPause.mock.calls).toEqual([
      ['a', []],
      ['b', ['meeting']],
    ]);
    expect(reevaluateCompanyPause.mock.calls).toEqual([['a'], ['b']]);
  });

  it('looks at the budgets again when a new month begins', () => {
    start({ a: 'running' });
    reevaluateCompanyPause.mockClear();
    vi.advanceTimersByTime(60_000);
    expect(reevaluateCompanyPause).not.toHaveBeenCalled();

    today = new Date(2026, 4, 1, 0, 0);
    vi.advanceTimersByTime(180_000);
    expect(reevaluateCompanyPause).toHaveBeenCalledTimes(1);
  });
});
