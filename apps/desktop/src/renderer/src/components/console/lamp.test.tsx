/** @vitest-environment jsdom */
import './test-setup';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Lamp } from './lamp';

describe('Lamp', () => {
  it('always shows its word, and hides the light from screen readers', () => {
    const { container } = render(<Lamp label="Running" tone="go" />);
    expect(screen.getByText('Running')).toBeInTheDocument();
    const led = container.querySelector('.led');
    expect(led).toHaveClass('led-go');
    expect(led).toHaveAttribute('aria-hidden', 'true');
  });

  it('is unlit and steady unless told otherwise', () => {
    const { container } = render(<Lamp label="Idle" />);
    expect(container.querySelector('.led')?.className).toBe('led');
  });

  it('blinks when something needs a person', () => {
    const { container } = render(<Lamp label="Waiting" tone="hold" blinking />);
    expect(container.querySelector('.led')).toHaveClass('led-hold', 'led-blink');
  });
});
