/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ChatView } from './chat-view.js';

import { useAppStore } from '@/store/app-store.js';
import { employee, installBridge, renderView, thread } from '@/test/harness';

function setup(listThreads: () => Promise<unknown>, companyId: string | null = 'co-1') {
  installBridge({ chat: { listThreads } });
  const { container } = renderView(<ChatView companyId={companyId} employees={[employee()]} />);
  return () => container.querySelector('[data-chat-view]')?.getAttribute('data-chat-view-state');
}

describe('ChatView', () => {
  it('asks for a workspace, and says when it is loading or empty', async () => {
    expect(setup(vi.fn(), null)()).toBe('no-company');
    const state = setup(async () => []);
    expect(state()).toBe('loading');
    expect(await screen.findByText('No conversations yet')).toBeInTheDocument();
    expect(state()).toBe('empty');
  });

  it('can retry a failed load', async () => {
    const listThreads = vi.fn().mockRejectedValueOnce(new Error('locked'));
    listThreads.mockResolvedValue([thread()]);
    const state = setup(listThreads);
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: /Ada Reyes/ })).toBeInTheDocument();
    expect(state()).toBe('ready');
  });

  it.each([
    {
      who: 'an employee',
      row: thread(),
      opens: { selectedEmployeeId: 'emp-ada', viewingAgentThread: false },
    },
    {
      who: 'the Copilot',
      row: thread({ isSystemAgent: true }),
      opens: { selectedEmployeeId: null, viewingCopilotThread: true },
    },
    {
      who: 'employees with each other',
      row: thread({ members: [{ memberId: 'emp-ada', memberKind: 'employee' }] }),
      opens: { selectedEmployeeId: null, viewingAgentThread: true },
    },
  ])('opens a conversation with $who in the drawer', async ({ row, opens }) => {
    setup(async () => [row]);
    await userEvent.click(await screen.findByRole('button', { name: /Ada Reyes/ }));
    expect(useAppStore.getState()).toMatchObject({
      chatOpen: true,
      activeThreadId: 'thread-1',
      ...opens,
    });
  });
});
