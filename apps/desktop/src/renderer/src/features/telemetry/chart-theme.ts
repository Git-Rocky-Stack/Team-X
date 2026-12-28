/**
 * Chart colors and type. Charts are drawn on a Glass, which redefines the text
 * and hairline tokens as phosphor, so the tokens below resolve to the display's
 * own ink in both finishes.
 */

export const CHART_GRID = 'var(--hairline)';

export const CHART_TICK = {
  fontSize: 12,
  fontFamily: 'var(--font-display)',
  fill: 'rgb(var(--muted-foreground))',
} as const;

/** Column under the pointer. */
export const CHART_CURSOR = { fill: 'rgb(var(--foreground) / 0.08)' } as const;

/** Usage is display cyan. Money is the amber of the seven-segment windows. */
export const CHART_SERIES = {
  tokens: 'rgb(var(--glow))',
  spend: 'rgb(var(--digit-ink))',
} as const;
