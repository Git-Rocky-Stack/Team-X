/** @vitest-environment jsdom */
import './test-setup';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Tag } from './index';

describe('Tag', () => {
  it('sets ids and counts in figures that hold their width', () => {
    render(
      <>
        <Tag>operator</Tag>
        <Tag mono>ticket 123</Tag>
      </>,
    );
    expect(screen.getByText('ticket 123')).toHaveClass('tabular-nums');
    expect(screen.getByText('operator')).not.toHaveClass('tabular-nums');
  });

  it('forwards attributes', () => {
    render(<Tag title="Written by hand">manual</Tag>);
    expect(screen.getByTitle('Written by hand')).toHaveTextContent('manual');
  });
});
