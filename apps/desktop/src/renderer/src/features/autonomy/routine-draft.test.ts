import type { Routine } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import {
  EMPTY_ROUTINE,
  buildSchedule,
  buildWorkConfig,
  draftFromRoutine,
  formatSchedule,
  isRoutineDraftValid,
} from './routine-draft.js';

const named = { ...EMPTY_ROUTINE, name: 'Triage', ticketTitle: 'Triage new tickets' };

describe('routine draft', () => {
  it('round-trips a weekly routine', () => {
    const schedule = { triggerKind: 'weekly', dayOfWeek: 0, timeOfDay: '07:30' } as const;
    const workConfig = {
      title: 'Plan the week',
      description: '',
      assigneeId: null,
      priority: 'high',
      labels: ['plan', 'weekly'],
    } as const;
    const draft = draftFromRoutine({
      name: 'Weekly plan',
      schedule,
      workConfig: { ...workConfig, labels: [...workConfig.labels] },
    } as Routine);
    expect(buildSchedule(draft)).toEqual(schedule);
    expect(buildWorkConfig(draft)).toEqual(workConfig);
  });

  it('splits labels and drops the empty ones', () => {
    expect(buildWorkConfig({ ...named, labels: ' a, ,b ,' }).labels).toEqual(['a', 'b']);
  });

  it('needs a name, a ticket title and a whole number of minutes', () => {
    expect(isRoutineDraftValid(named)).toBe(true);
    expect(isRoutineDraftValid({ ...named, name: ' ' })).toBe(false);
    expect(isRoutineDraftValid({ ...named, ticketTitle: '' })).toBe(false);
    const interval = { ...named, triggerKind: 'interval' } as const;
    expect(isRoutineDraftValid({ ...interval, intervalMinutes: '15' })).toBe(true);
    expect(isRoutineDraftValid({ ...interval, intervalMinutes: '0' })).toBe(false);
    expect(isRoutineDraftValid({ ...interval, intervalMinutes: '1.5' })).toBe(false);
  });

  it('says a schedule in words', () => {
    expect(formatSchedule({ triggerKind: 'interval', intervalMinutes: 60 })).toBe('Every hour');
    expect(formatSchedule({ triggerKind: 'interval', intervalMinutes: 720 })).toBe(
      'Every 12 hours',
    );
    expect(formatSchedule({ triggerKind: 'interval', intervalMinutes: 90 })).toBe(
      'Every 90 minutes',
    );
    expect(formatSchedule({ triggerKind: 'weekly', dayOfWeek: 0, timeOfDay: '09:00' })).toBe(
      'Sundays at 09:00',
    );
  });
});
