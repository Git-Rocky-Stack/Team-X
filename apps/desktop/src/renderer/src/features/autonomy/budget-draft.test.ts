import type { BudgetPolicy } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import {
  budgetTerms,
  draftFromPolicy,
  emptyBudgetDraft,
  isBudgetDraftValid,
} from './budget-draft.js';
import { budgetAlert, budgetUsed } from './budget-status.js';

const policy: BudgetPolicy = {
  id: 'b1',
  companyId: 'c1',
  scopeKind: 'employee',
  scopeRefId: 'e1',
  period: 'monthly',
  hardCapUsd: '40.500000',
  warningThresholdPct: 75,
  autoPause: true,
  requireApprovalAboveUsd: '25.000000',
  enabled: true,
  createdAt: 0,
  updatedAt: 0,
};

describe('budget draft', () => {
  it('shows stored amounts the way a person types them, and saves them back', () => {
    const draft = draftFromPolicy(policy);
    expect(draft).toMatchObject({ hardCapUsd: '40.5', approvalAboveUsd: '25' });
    expect(budgetTerms(draft)).toEqual({
      hardCapUsd: '40.5',
      warningThresholdPct: 75,
      autoPause: true,
      requireApprovalAboveUsd: '25',
    });
  });

  it('clears the approval line when the field is emptied', () => {
    const draft = { ...draftFromPolicy(policy), approvalAboveUsd: ' ' };
    expect(isBudgetDraftValid(draft)).toBe(true);
    expect(budgetTerms(draft).requireApprovalAboveUsd).toBeNull();
  });

  it.each([
    { hardCapUsd: '' },
    { hardCapUsd: '-1' },
    { warningPct: '0' },
    { warningPct: '101' },
    { warningPct: '7.5' },
    { approvalAboveUsd: 'lots' },
    { targetId: '' },
  ])('refuses %o', (change) => {
    expect(isBudgetDraftValid({ ...emptyBudgetDraft('c1'), ...change })).toBe(false);
  });
});

describe('budget status', () => {
  it('never warns for a budget that is switched off', () => {
    expect(budgetAlert({ enabled: false, alertLevel: 'exceeded', unpricedRunCount: 0 })).toEqual({
      label: 'Off',
      tone: 'off',
    });
    expect(budgetAlert({ enabled: true, alertLevel: 'exceeded', unpricedRunCount: 0 }).tone).toBe(
      'fault',
    );
  });

  it('measures spend against the cap', () => {
    expect(budgetUsed({ currentSpendUsd: '10', hardCapUsd: '40' })).toBe(0.25);
    expect(budgetUsed({ currentSpendUsd: '90', hardCapUsd: '40' })).toBe(1);
    expect(budgetUsed({ currentSpendUsd: '1', hardCapUsd: '0' })).toBe(1);
    expect(budgetUsed({ currentSpendUsd: '0', hardCapUsd: '0' })).toBe(0);
  });
});
