/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { DashboardEvent, ListEventsRequest } from '@team-x/shared-types';
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useTimelineEvents } from './use-events.js';

import { installBridge, renderQueryHook } from '@/test/harness';

const PAGE = 50;
const event = (createdAt: number) => ({ id: `evt-${createdAt}`, createdAt }) as DashboardEvent;

/** The newest event the main process has. Events are numbered from 1. */
let newest: number;
const list = vi.fn(async ({ cursor, limit = PAGE }: ListEventsRequest) => {
  const from = cursor === undefined ? newest : cursor - 1;
  const length = Math.min(limit, from);
  const events = Array.from({ length }, (_, index) => event(from - index));
  return { events, nextCursor: from > length ? from - length + 1 : null };
});

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
/** One poll, and a moment for its answer to reach the screen. */
const tick = () => settle(5_010);

beforeEach(() => {
  vi.useFakeTimers();
  newest = 200;
  list.mockClear();
  installBridge({ events: { list } });
});
afterEach(() => {
  vi.useRealTimers();
});

async function openThreePages() {
  const { result } = renderQueryHook(() => useTimelineEvents('co-1'));
  await settle();
  for (let page = 0; page < 2; page++) {
    act(() => void result.current.fetchNextPage());
    await settle();
  }
  expect(result.current.events).toHaveLength(3 * PAGE);
  return result;
}

const span = (events: DashboardEvent[]) => [
  events[0]?.createdAt,
  events.at(-1)?.createdAt,
  events.length,
];

describe('useTimelineEvents', () => {
  it('reads one page per tick, however many are loaded', async () => {
    const result = await openThreePages();
    const before = result.current.events;
    list.mockClear();
    await tick();
    expect(list).toHaveBeenCalledExactlyOnceWith({ companyId: 'co-1', limit: PAGE });
    expect(result.current.events).toBe(before);
  });

  it('puts new events on top, and keeps the older ones that were loaded', async () => {
    const result = await openThreePages();
    newest = 203;
    await tick();
    expect(span(result.current.events)).toEqual([203, 51, 3 * PAGE + 3]);
    newest = 204;
    await tick();
    expect(span(result.current.events)).toEqual([204, 51, 3 * PAGE + 4]);
    act(() => void result.current.fetchNextPage());
    await settle();
    expect(span(result.current.events)).toEqual([204, 1, 204]);
  });

  it('starts over when more has happened than one page can bridge', async () => {
    const result = await openThreePages();
    newest = 400;
    await tick();
    expect(span(result.current.events)).toEqual([400, 351, PAGE]);
    act(() => void result.current.fetchNextPage());
    await settle();
    expect(span(result.current.events)).toEqual([400, 301, 2 * PAGE]);
  });
});
