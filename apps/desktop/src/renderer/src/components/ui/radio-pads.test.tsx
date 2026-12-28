/** @vitest-environment jsdom */
import '../console/test-setup';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { RadioPads } from './radio-pads';

const OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'high', label: 'High' },
] as const;

describe('RadioPads', () => {
  it('is a named set of radio buttons', async () => {
    const onChange = vi.fn();
    render(<RadioPads label="Priority" options={OPTIONS} value="low" onChange={onChange} />);
    expect(screen.getByRole('group', { name: 'Priority' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Low' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'High' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('high');
  });

  it('can start with nothing chosen, and be switched off', () => {
    render(
      <RadioPads label="Priority" options={OPTIONS} value={null} onChange={vi.fn()} disabled />,
    );
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).not.toBeChecked();
      expect(radio).toBeDisabled();
    }
  });
});
