import { describe, expect, it } from 'vitest';

import { employeeLevelLabel, employeeStatus, groupByLevel } from './employee-labels.js';

describe('employeeStatus', () => {
  it('names each live state and marks only the resting one idle', () => {
    expect(employeeStatus('thinking')).toMatchObject({ word: 'Thinking', idle: false });
    expect(employeeStatus('blocked').lamp).toEqual({ label: 'Blocked', tone: 'hold' });
    expect(employeeStatus('error').lamp.tone).toBe('fault');
    expect(employeeStatus('idle')).toMatchObject({ word: 'Idle', idle: true });
    expect(employeeStatus('fired')).toMatchObject({ word: 'Fired', idle: false });
  });
});

describe('employee levels', () => {
  it('folds the role-pack spelling into the same band', () => {
    expect(employeeLevelLabel('senior_management')).toBe('Senior management');
    expect(employeeLevelLabel('senior-management')).toBe('Senior management');
  });

  it('groups in seniority order, keeps unknown levels, and drops empty bands', () => {
    const groups = groupByLevel([
      { level: 'ic' },
      { level: 'wizard' },
      { level: 'officer' },
      { level: 'ic' },
    ]);
    expect(groups.map((g) => [g.label, g.members.length])).toEqual([
      ['Officers', 1],
      ['Individual contributors', 2],
      ['Other', 1],
    ]);
  });
});
