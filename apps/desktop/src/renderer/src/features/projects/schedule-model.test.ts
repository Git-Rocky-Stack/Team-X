import type { ScheduleItem } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import {
  addDays,
  entryLabel,
  isOverdue,
  planWeek,
  startOfDay,
  startOfWeek,
} from './schedule-model';

const WEDNESDAY = new Date(2026, 11, 23, 14, 30).getTime();

function item(overrides: Partial<ScheduleItem> & Pick<ScheduleItem, 'id' | 'startsAt'>) {
  return {
    title: overrides.id,
    status: 'scheduled',
    kind: 'task',
    sourceKind: 'manual',
    ...overrides,
  } as ScheduleItem;
}

const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).getTime();
const ids = (items: ScheduleItem[]) => items.map((entry) => entry.id);

describe('calendar arithmetic', () => {
  it('lands on local midnight for every day of a year, clock changes included', () => {
    const start = startOfDay(WEDNESDAY);
    for (let days = 0; days < 366; days += 1) {
      const day = addDays(start, days);
      expect(startOfDay(day)).toBe(day);
    }
  });

  it('starts the week on Sunday', () => {
    expect(startOfWeek(WEDNESDAY)).toBe(new Date(2026, 11, 20).getTime());
    expect(startOfWeek(at(20, 0))).toBe(new Date(2026, 11, 20).getTime());
  });
});

describe('isOverdue', () => {
  it('waits until the day is over', () => {
    expect(isOverdue(item({ id: 'a', startsAt: at(23, 8) }), WEDNESDAY)).toBe(false);
    expect(isOverdue(item({ id: 'a', startsAt: at(22) }), WEDNESDAY)).toBe(true);
  });

  it('ignores finished items', () => {
    expect(isOverdue(item({ id: 'a', startsAt: at(1), status: 'completed' }), WEDNESDAY)).toBe(
      false,
    );
  });
});

describe('planWeek', () => {
  const week = planWeek(
    [
      item({ id: 'later', startsAt: at(29) }),
      item({ id: 'wed-late', startsAt: at(23, 17) }),
      item({ id: 'wed-early', startsAt: at(23, 8), status: 'completed' }),
      item({ id: 'missed', startsAt: at(10) }),
      item({ id: 'missed-this-week', startsAt: at(21) }),
      item({ id: 'done-before', startsAt: at(9), status: 'completed' }),
      item({ id: 'cancelled', startsAt: at(24), status: 'cancelled' }),
    ],
    startOfWeek(WEDNESDAY),
    WEDNESDAY,
  );

  it('puts each item on its day, in time order, and marks today', () => {
    expect(week.days.map((day) => ids(day.items))).toEqual([
      [],
      ['missed-this-week'],
      [],
      ['wed-early', 'wed-late'],
      [],
      [],
      [],
    ]);
    expect(week.days.map((day) => day.isToday).indexOf(true)).toBe(3);
  });

  it('lists every open item exactly once', () => {
    expect(ids(week.overdue)).toEqual(['missed']);
    expect(ids(week.later)).toEqual(['later']);
  });
});

describe('entryLabel', () => {
  it('names the source of a derived entry and the kind of a manual one', () => {
    expect(entryLabel({ sourceKind: 'ticket_due', kind: 'deadline' })).toBe('Ticket due');
    expect(entryLabel({ sourceKind: 'manual', kind: 'milestone' })).toBe('Milestone');
  });
});
