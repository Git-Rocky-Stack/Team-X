/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { act, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useSystemLampData } from './system-lamp-data.js';

import { useAppStore } from '@/store/app-store.js';
import { installBridge, renderQueryHook, scheduleEntry } from '@/test/harness.js';

const NOW = new Date(2026, 11, 28, 12, 0).getTime();

beforeEach(() => void vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

it('counts a reminder for the Queue lamp from its time on', async () => {
  const list = vi.fn(async () => [scheduleEntry({ reminderAt: NOW + 60_000 })]);
  installBridge({ schedule: { list } });
  useAppStore.setState({ companyId: 'co-1' });
  const { result } = renderQueryHook(() => useSystemLampData());
  await waitFor(() => expect(list).toHaveBeenCalled());
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(result.current.inputs.queueUnread).toBe(0);
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(result.current.inputs.queueUnread).toBe(1);
});
