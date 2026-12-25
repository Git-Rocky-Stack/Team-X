/** @vitest-environment jsdom */
import './test-setup';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { LampRow, type LampSpec } from './lamp-row';

const LAMPS: LampSpec[] = [
  { id: 'models', label: 'Models', tone: 'go' },
  { id: 'budget', label: 'Budget', tone: 'fault', alert: true },
  { id: 'network', label: 'Network', tone: 'off' },
];

function setup(lamps = LAMPS) {
  const onNavigate = vi.fn();
  const onAcknowledge = vi.fn();
  const row = (current: LampSpec[]) => (
    <LampRow
      label="System status"
      lamps={current}
      onNavigate={onNavigate}
      onAcknowledge={onAcknowledge}
    />
  );
  const { rerender, container } = render(row(lamps));
  return {
    onNavigate,
    onAcknowledge,
    container,
    update: (next: LampSpec[]) => rerender(row(next)),
  };
}

describe('LampRow', () => {
  it('shows every lamp in order', () => {
    const { container } = setup();
    expect([...container.querySelectorAll('[data-lamp]')].map((lamp) => lamp.textContent)).toEqual([
      'Models',
      'Budget',
      'Network',
    ]);
  });

  it('opens the source of a lit lamp, and leaves an unlit one inert', async () => {
    const { onNavigate } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Models. Open' }));
    expect(onNavigate).toHaveBeenCalledWith('models');
    expect(screen.queryByRole('button', { name: /Network/ })).toBeNull();
  });

  it('acknowledges on the first press and opens on the second, without losing focus', async () => {
    const { onNavigate, onAcknowledge, update } = setup();
    const budget = screen.getByRole('button', { name: /Budget, unacknowledged warning/ });
    await userEvent.click(budget);
    expect(onAcknowledge).toHaveBeenCalledWith('budget');
    expect(onNavigate).not.toHaveBeenCalled();

    update(LAMPS.map((lamp) => (lamp.id === 'budget' ? { ...lamp, acknowledged: true } : lamp)));
    expect(screen.getByRole('button', { name: 'Budget. Open' })).toBe(budget);
    expect(budget).toHaveFocus();
    await userEvent.click(budget);
    expect(onNavigate).toHaveBeenCalledWith('budget');
  });

  it('announces only how many warnings are waiting', () => {
    const { update } = setup();
    expect(screen.getByRole('group', { name: 'System status' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 unacknowledged warning');

    update([
      { id: 'a', label: 'A', tone: 'fault', alert: true },
      { id: 'b', label: 'B', tone: 'hold', alert: true },
    ]);
    expect(screen.getByRole('status')).toHaveTextContent('2 unacknowledged warnings');

    update([{ id: 'a', label: 'A', tone: 'go' }]);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
