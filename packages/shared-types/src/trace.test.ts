/**
 * H4 audit 2026-05-07 — TraceId helper tests.
 */

import { describe, expect, it } from 'vitest';

import { generateTraceId } from './trace.js';

describe('generateTraceId', () => {
  it('produces a 32-char lowercase hex string', () => {
    const id = generateTraceId();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
  });

  it('produces a different value on each call (high entropy — collision unlikely)', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      ids.add(generateTraceId());
    }
    // 1000 unique 128-bit IDs — no collisions expected at this scale.
    expect(ids.size).toBe(1000);
  });

  it('never returns the all-zero W3C-reserved invalid value', () => {
    // Statistically impossible at 128 bits but still worth pinning the
    // explicit guard in trace.ts.
    for (let i = 0; i < 100; i++) {
      expect(generateTraceId()).not.toBe('0'.repeat(32));
    }
  });
});
