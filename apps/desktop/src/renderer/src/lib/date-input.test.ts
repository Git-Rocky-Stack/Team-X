import { describe, expect, it } from 'vitest';

import { fromDateInput, toDateInput } from './date-input.js';

describe('date inputs', () => {
  it('round-trips a calendar day in local time', () => {
    const timestamp = fromDateInput('2027-02-08');
    expect(toDateInput(timestamp)).toBe('2027-02-08');
    expect(new Date(timestamp ?? 0).getDate()).toBe(8);
  });

  it('reads the time field when there is one', () => {
    const date = new Date(fromDateInput('2027-02-08', '09:30') ?? 0);
    expect([date.getHours(), date.getMinutes()]).toEqual([9, 30]);
  });

  it('treats empty and unusable values as unset', () => {
    expect(fromDateInput('')).toBeNull();
    expect(fromDateInput('not a date')).toBeNull();
    expect(fromDateInput('2027-02-08', 'xx:yy')).toBeNull();
    expect(toDateInput(null)).toBe('');
  });
});
