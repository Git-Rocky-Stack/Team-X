import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type CompanyPauses, createCompanyPauses } from './company-pauses.js';

describe('company pauses', () => {
  const emit = vi.fn();
  const setStatus = vi.fn();
  const onChange = vi.fn();
  let pauses: CompanyPauses;

  const lastStatus = () => setStatus.mock.lastCall?.[1];
  const emitted = () => emit.mock.calls.map(([event]) => [event.type, event.payload]);

  beforeEach(() => {
    vi.clearAllMocks();
    pauses = createCompanyPauses({ bus: { emit }, setStatus, onChange });
  });

  it('keeps a budget pause when a meeting ends', () => {
    pauses.pause('c', 'budget');
    pauses.pause('c', 'meeting');
    expect(lastStatus()).toBe('meeting');

    pauses.resume('c', 'meeting');

    expect(pauses.reasonsFor('c')).toEqual(['budget']);
    expect(lastStatus()).toBe('budget-paused');
  });

  it('works again when the last reason ends', () => {
    pauses.pause('c', 'budget');
    pauses.resume('c', 'budget');
    expect(pauses.reasonsFor('c')).toEqual([]);
    expect(lastStatus()).toBe('running');
  });

  it('announces each change once, with the reasons that hold after it', () => {
    pauses.pause('c', 'budget');
    pauses.pause('c', 'budget');
    pauses.pause('c', 'person');
    pauses.resume('c', 'budget');
    pauses.resume('c', 'budget');

    expect(emitted()).toEqual([
      ['company.paused', { companyId: 'c', reason: 'budget', reasons: ['budget'] }],
      ['company.paused', { companyId: 'c', reason: 'person', reasons: ['person', 'budget'] }],
      ['company.resumed', { companyId: 'c', reason: 'budget', reasons: ['person'] }],
    ]);
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('restores reasons after a restart without announcing them', () => {
    pauses.restore('c', ['person', 'meeting']);
    expect(pauses.reasonsFor('c')).toEqual(['person', 'meeting']);
    expect(lastStatus()).toBe('paused');
    expect(emit).not.toHaveBeenCalled();
  });

  it('is drained when the last running turn ends', async () => {
    const done = vi.fn();
    pauses.turnStarted('c');
    pauses.turnStarted('c');
    const drained = pauses.drained('c').then(done);
    pauses.turnFinished('c');
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();

    pauses.turnFinished('c');
    await drained;
    expect(done).toHaveBeenCalled();
  });
});
