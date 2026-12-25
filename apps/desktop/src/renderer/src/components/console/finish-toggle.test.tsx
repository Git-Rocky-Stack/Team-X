/** @vitest-environment jsdom */
import './test-setup';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { FinishToggle } from './index';

describe('FinishToggle', () => {
  it.each([
    { finish: 'dark', pressed: 'false', next: 'light' },
    { finish: 'light', pressed: 'true', next: 'dark' },
  ] as const)('switches from $finish to $next', async ({ finish, pressed, next }) => {
    const onChange = vi.fn();
    render(<FinishToggle finish={finish} onChange={onChange} />);
    const pad = screen.getByRole('button', { name: 'Light' });
    expect(pad).toHaveAttribute('aria-pressed', pressed);
    expect(pad).toHaveAttribute('title', `Switch to the ${next} finish`);
    await userEvent.click(pad);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(next);
  });
});
