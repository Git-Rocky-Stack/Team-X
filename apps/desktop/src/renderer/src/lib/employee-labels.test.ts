import { describe, expect, it } from 'vitest';

import {
  currentStatus,
  employeeLevelLabel,
  employeeStatus,
  groupByLevel,
} from './employee-labels.js';

describe('employeeStatus', () => {
  it('names each live state and marks only the resting one idle', () => {
    expect(employeeStatus('thinking')).toMatchObject({ word: 'Thinking', idle: false });
    expect(employeeStatus('blocked').lamp).toEqual({ label: 'Blocked', tone: 'hold' });
    expect(employeeStatus('error').lamp.tone).toBe('fault');
    expect(employeeStatus('idle')).toMatchObject({ word: 'Idle', idle: true });
    expect(employeeStatus('fired')).toMatchObject({ word: 'Fired', idle: false });
  });
});

describe('currentStatus', () => {
  it.each([
    // stored, at work, has a blocked ticket, shown
    ['idle', false, false, 'idle'],
    ['idle', false, true, 'blocked'],
    ['error', false, false, 'error'],
    ['error', false, true, 'error'],
    ['idle', true, true, 'thinking'],
    ['error', true, true, 'thinking'],
    ['fired', true, true, 'fired'],
  ] as const)('stored %s, at work %s, blocked ticket %s: %s', (status, atWork, blocked, shown) => {
    expect(currentStatus({ status }, atWork, blocked)).toBe(shown);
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
