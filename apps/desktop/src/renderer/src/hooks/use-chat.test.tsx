/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { DashboardEvent } from '@team-x/shared-types';
import { waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useThreadList } from './use-chat';
import { useEventRefresh } from './use-event-refresh';

import { installBridge, renderQueryHook, thread } from '@/test/harness';

function setup() {
  const listThreads = vi.fn(async () => [thread({ id: 'known' })]);
  const { emit } = installBridge({ chat: { listThreads } });
  const { result } = renderQueryHook(() => {
    useEventRefresh();
    return useThreadList('co-1');
  });
  const send = (type: DashboardEvent['type'], payload: object, companyId = 'co-1') =>
    emit({ type, companyId, payload });
  return { result, listThreads, send };
}

describe('useThreadList', () => {
  it('refreshes when an event names a thread it does not hold', async () => {
    const { result, listThreads, send } = setup();
    await waitFor(() => expect(result.current.data).toHaveLength(1));

    listThreads.mockResolvedValue([thread({ id: 'known' }), thread({ id: 'new' })]);
    send('work.started', { threadId: 'new' });

    await waitFor(() => expect(result.current.data).toHaveLength(2));
  });

  it('stays put for a thread it holds, streamed text and other workspaces', async () => {
    const { result, listThreads, send } = setup();
    await waitFor(() => expect(result.current.data).toHaveLength(1));

    send('work.started', { threadId: 'known' });
    send('token.delta', { threadId: 'new' });
    send('work.started', { threadId: 'new' }, 'co-2');
    send('company.updated', {});

    expect(listThreads).toHaveBeenCalledTimes(1);
  });

  it('refreshes when a Copilot run ends', async () => {
    const { result, listThreads, send } = setup();
    await waitFor(() => expect(result.current.data).toHaveLength(1));

    send('agentic.completed', { threadId: 'known' });

    await waitFor(() => expect(listThreads).toHaveBeenCalledTimes(2));
  });
});
