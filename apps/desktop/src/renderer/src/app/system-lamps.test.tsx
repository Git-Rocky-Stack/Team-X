/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

const setActiveView = vi.fn();
const acknowledgeLamp = vi.fn();

vi.mock('./system-lamp-data', () => ({
  useSystemLampData: () => ({
    inputs: {
      queueUnread: 2,
      runtime: { stateTone: 'danger', sessionCount: 1 },
      budget: { configured: true, usedPct: 50, periodKey: 'p1', cannotCountAll: false },
      approvalsPending: 0,
      approvalsNewestId: null,
      meetingsActive: 1,
      acked: {},
    },
    setActiveView,
    acknowledgeLamp,
  }),
}));

import { SystemLamps } from './system-lamps';

describe('SystemLamps', () => {
  it('shows all five lamps', () => {
    render(<SystemLamps />);
    const lamps = screen.getByRole('group', { name: 'System lamps' });
    expect([...lamps.querySelectorAll('[data-lamp]')].map((lamp) => lamp.textContent)).toEqual([
      'Queue',
      'Models',
      'Budget',
      'Approvals',
      'Meetings',
    ]);
  });

  it('opens the view a lit lamp reports on', async () => {
    render(<SystemLamps />);
    await userEvent.click(screen.getByRole('button', { name: 'Meetings. Open' }));
    expect(setActiveView).toHaveBeenCalledWith('meetings');
  });

  it('acknowledges a blinking lamp with the fingerprint of its alert', async () => {
    render(<SystemLamps />);
    await userEvent.click(screen.getByRole('button', { name: /Models, unacknowledged/ }));
    expect(acknowledgeLamp).toHaveBeenCalledWith('gguf', expect.stringContaining('gguf:'));
    expect(setActiveView).not.toHaveBeenCalledWith('autonomy');
  });
});
