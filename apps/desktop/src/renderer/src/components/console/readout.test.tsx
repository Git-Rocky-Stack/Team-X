/**
 * Readout — console readout render tests (Sweep Phase 4a, Task 2).
 *
 * @vitest-environment jsdom
 */
import './test-setup';

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Readout } from './index';

describe('Readout (console)', () => {
  it('renders label, value, and hint', () => {
    render(<Readout label="Operators" value="4" hint="human supervisors" />);
    expect(screen.getByText('Operators')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('human supervisors')).toBeInTheDocument();
  });

  it('lights digits for figures and keeps names as text', () => {
    const { container, rerender } = render(<Readout label="Memory" value="63.5 GB" />);
    expect(container.querySelector('.digits')).not.toBeNull();

    rerender(<Readout label="Build" value="b9371" />);
    expect(container.querySelector('.digits')).not.toBeNull();

    rerender(<Readout label="Graphics card" value="NVIDIA RTX PRO 2000" />);
    expect(container.querySelector('.digits')).toBeNull();
    expect(screen.getByText('NVIDIA RTX PRO 2000')).toHaveClass('glass');
  });

  it('renders as a button and fires onClick when interactive', () => {
    const onClick = vi.fn();
    render(<Readout label="Open" value="2" onClick={onClick} />);
    screen.getByRole('button').click();
    expect(onClick).toHaveBeenCalledOnce();
  });
});
