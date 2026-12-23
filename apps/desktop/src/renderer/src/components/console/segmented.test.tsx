/** @vitest-environment jsdom */
import './test-setup';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Segmented, SubTabs } from './index';

const RANGES = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
] as const;

describe('Segmented', () => {
  it('names the group, latches the chosen pad and reports the other', async () => {
    const onChange = vi.fn();
    render(<Segmented label="Range" options={RANGES} value="day" onChange={onChange} />);
    expect(screen.getByRole('group', { name: 'Range' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Day' })).toHaveAttribute('aria-pressed', 'true');
    const week = screen.getByRole('button', { name: 'Week' });
    expect(week).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(week);
    expect(onChange).toHaveBeenCalledExactlyOnceWith('week');
  });
});

describe('SubTabs', () => {
  it('is navigation: it marks the current page', async () => {
    const onChange = vi.fn();
    render(<SubTabs label="Report views" tabs={RANGES} value="week" onChange={onChange} />);
    expect(screen.getByRole('navigation', { name: 'Report views' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-current', 'page');
    const day = screen.getByRole('button', { name: 'Day' });
    expect(day).not.toHaveAttribute('aria-current');
    await userEvent.click(day);
    expect(onChange).toHaveBeenCalledExactlyOnceWith('day');
  });
});
