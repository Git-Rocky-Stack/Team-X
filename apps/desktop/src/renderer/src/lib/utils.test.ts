import { describe, expect, it } from 'vitest';

import { cn } from './utils';

describe('cn() custom fontSize class-groups', () => {
  it('keeps a custom text-size alongside a text color (no false conflict)', () => {
    expect(cn('text-caption', 'text-go')).toBe('text-caption text-go');
    expect(cn('text-silk', 'text-muted-foreground')).toBe('text-silk text-muted-foreground');
  });

  it('still collapses two sizes to the later one', () => {
    expect(cn('text-heading', 'text-body')).toBe('text-body');
    expect(cn('text-caption', 'text-xs')).toBe('text-xs');
    expect(cn('text-code-sm', 'text-silk')).toBe('text-silk');
  });
});
