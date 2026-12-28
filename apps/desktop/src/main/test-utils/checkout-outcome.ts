import { expect } from 'vitest';

import type { ClaimTicketCheckoutResult } from '../db/repos/ticket-checkouts.js';

type Outcome = ClaimTicketCheckoutResult['outcome'];
type ResultFor<O extends Outcome> = Extract<ClaimTicketCheckoutResult, { outcome: O }>;

function hasOutcome<O extends Outcome>(
  result: ClaimTicketCheckoutResult,
  outcome: O,
): result is ResultFor<O> {
  return result.outcome === outcome;
}

/** Fails the test unless the claim ended as expected, then returns it with that outcome's fields. */
export function expectOutcome<O extends Outcome>(
  result: ClaimTicketCheckoutResult,
  outcome: O,
): ResultFor<O> {
  if (!hasOutcome(result, outcome)) {
    expect.fail(`expected the claim to end as "${outcome}", it ended as "${result.outcome}"`);
  }
  return result;
}
