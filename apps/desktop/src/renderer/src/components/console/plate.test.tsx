/** @vitest-environment jsdom */
import './test-setup';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Glass, Plate } from './index';

describe('Plate', () => {
  it('titles its content and keeps the screws out of the accessibility tree', () => {
    const { container } = render(
      <Plate
        title="Employee queues"
        note="11 employees"
        action={<button type="button">Open</button>}
      >
        <p>content</p>
      </Plate>,
    );
    expect(screen.getByRole('heading', { name: 'Employee queues' })).toBeInTheDocument();
    expect(screen.getByText('11 employees')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
    expect(screen.getByText('content')).toBeInTheDocument();
    const screws = [...container.querySelectorAll('.screw')];
    expect(screws.length).toBeGreaterThanOrEqual(4);
    for (const screw of screws) expect(screw.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('has no heading when the view already names it', () => {
    render(<Plate>content</Plate>);
    expect(screen.queryByRole('heading')).toBeNull();
  });
});

describe('Glass', () => {
  it('is cyan for what the app reports and amber for what you set', () => {
    const { container, rerender } = render(<Glass className="p-4">42</Glass>);
    expect(container.firstElementChild).toHaveClass('glass', 'p-4');
    expect(container.firstElementChild).not.toHaveClass('glass-amber');
    rerender(<Glass tone="amber">42</Glass>);
    expect(container.firstElementChild).toHaveClass('glass', 'glass-amber');
  });
});
