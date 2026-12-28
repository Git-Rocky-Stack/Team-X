import { describe, expect, it } from 'vitest';

import { PRIORITIES, TICKET_STATUSES, isRaisedPriority, workLabel } from './work-labels.js';

describe('work labels', () => {
  it('names a stored status and gives it one lamp tone', () => {
    expect(workLabel(TICKET_STATUSES, 'in-progress')).toMatchObject({
      label: 'In progress',
      tone: 'live',
    });
  });

  it('shows a value it does not know as itself, unlit', () => {
    expect(workLabel(TICKET_STATUSES, 'parked')).toEqual({ label: 'parked', tone: 'off' });
  });

  it('raises only high and critical', () => {
    expect(PRIORITIES.map((p) => p.value).filter(isRaisedPriority)).toEqual(['high', 'critical']);
  });
});
