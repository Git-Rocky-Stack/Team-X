/** @vitest-environment jsdom */
import './test-setup';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SubviewState } from './index';

describe('SubviewState', () => {
  it('says what is empty and how to fill it, without a lamp', () => {
    const { container } = render(
      <SubviewState
        testId="state"
        state="empty"
        title="No tickets yet"
        description="File one to give someone work."
        action={<button type="button">File a ticket</button>}
      />,
    );
    expect(screen.getByText('No tickets yet')).toBeInTheDocument();
    expect(screen.getByText('File one to give someone work.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'File a ticket' })).toBeInTheDocument();
    expect(container.querySelector('.led')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('marks itself busy while loading', () => {
    render(<SubviewState testId="state" state="loading" title="Loading tickets" />);
    expect(screen.getByTestId('state')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Loading')).toBeInTheDocument();
  });

  it('announces a failure', () => {
    render(<SubviewState state="error" title="Tickets could not be loaded" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Tickets could not be loaded');
  });
});
