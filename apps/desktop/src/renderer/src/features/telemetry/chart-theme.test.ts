import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import * as theme from './chart-theme.js';

const css = readFileSync(new URL('../../styles/globals.css', import.meta.url), 'utf8');

describe('chart theme', () => {
  // A chart drawn with a token nobody defines renders black on black, and
  // nothing else notices.
  it('only names tokens the stylesheet defines', () => {
    const used = [...JSON.stringify(theme).matchAll(/var\((--[\w-]+)\)/g)].map(([, name]) => name);
    expect(used.length).toBeGreaterThan(0);
    for (const token of used) expect(css).toMatch(new RegExp(`${token}\\s*:`));
  });

  it('keeps ticks at a readable size', () => {
    expect(theme.CHART_TICK.fontSize).toBeGreaterThanOrEqual(11);
  });

  it('tells usage and money apart', () => {
    expect(theme.CHART_SERIES.tokens).not.toBe(theme.CHART_SERIES.spend);
  });
});
