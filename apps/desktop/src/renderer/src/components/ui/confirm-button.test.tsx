/** @vitest-environment jsdom */
import '../console/test-setup';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfirmButton } from './confirm-button';

const onEscape = vi.fn();

// A dialog around the button would close on Escape.
function closeOnEscape(event: KeyboardEvent) {
  if (event.key === 'Escape') onEscape();
}

beforeEach(() => {
  onEscape.mockClear();
  document.body.addEventListener('keydown', closeOnEscape);
});

afterEach(() => {
  document.body.removeEventListener('keydown', closeOnEscape);
});

function setup(pending = false) {
  const onConfirm = vi.fn();
  render(
    <ConfirmButton
      label="Delete"
      confirmLabel="Delete project"
      pendingLabel="Deleting…"
      pending={pending}
      onConfirm={onConfirm}
    />,
  );
  return { onConfirm };
}

describe('ConfirmButton', () => {
  it('takes two presses', async () => {
    const { onConfirm } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Delete project' }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('disarms when focus leaves', async () => {
    setup();
    await userEvent.click(screen.getByRole('button'));
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('spends the first Escape on disarming, not on closing the panel', async () => {
    setup();
    await userEvent.click(screen.getByRole('button'));
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(onEscape).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(onEscape).toHaveBeenCalledOnce();
  });

  it('says what it is doing', () => {
    setup(true);
    expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled();
  });
});
