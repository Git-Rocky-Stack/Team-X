import type { CSSProperties } from 'react';

import { Glass } from './glass';

import { cn } from '@/lib/utils';

type Cell = { kind: 'digit' | 'unit'; text: string } | { kind: 'point' | 'gap' | 'dark' };

/** Fewer digits than this leave dark cells in front, so a row of counts lines up. */
const MIN_DIGITS = 3;

/** Splits a figure such as `$1,240.50`, `3 of 5` or `2m 40s` into display cells. */
export function readoutCells(value: string): Cell[] {
  const cells: Cell[] = [];
  for (const part of value.match(/\d|[.,](?=\d)|(?:[^\d.,]|[.,](?!\d))+/g) ?? []) {
    if (/^\d$/.test(part)) cells.push({ kind: 'digit', text: part });
    else if (part === '.') cells.push({ kind: 'point' });
    else if (part === ',') cells.push({ kind: 'gap' });
    else if (part.trim()) cells.push({ kind: 'unit', text: part.trim() });
  }
  const isCount = cells.every((cell) => cell.kind === 'digit');
  const dark = isCount ? Math.max(0, MIN_DIGITS - cells.length) : 0;
  return [...Array.from({ length: dark }, () => ({ kind: 'dark' }) as const), ...cells];
}

/** A figure starts with a digit, at most one sign ahead of it: `$4`, `b9371`, not `RTX 2000`. */
const FIGURE = /^\D?\d/;

function Digits({ value }: { value: string }) {
  return (
    <span className="digits">
      <span className="sr-only">{value}</span>
      {readoutCells(value).map((cell, index) => {
        // Cells have no identity beyond their place in the window.
        const key = index;
        switch (cell.kind) {
          case 'digit':
          case 'dark':
            return (
              <span
                key={key}
                aria-hidden="true"
                className="digit"
                style={
                  { '--digit': cell.kind === 'digit' ? Number(cell.text) : 10 } as CSSProperties
                }
              />
            );
          case 'point':
            return <span key={key} aria-hidden="true" className="digit-point" />;
          case 'gap':
            return <span key={key} aria-hidden="true" className="w-1" />;
          default:
            return (
              <span key={key} aria-hidden="true" className="whitespace-pre">
                {cell.text}
              </span>
            );
        }
      })}
    </span>
  );
}

interface ReadoutProps {
  label: string;
  /** Figures light the seven-segment window; words go on glass. */
  value: string;
  hint?: string;
  /** Puts an amber or red LED beside the label. */
  tone?: 'hold' | 'fault';
  /** Opens the view the figure comes from. The label is underlined to say so. */
  onClick?: () => void;
  className?: string;
}

/** One headline figure. */
export function Readout({ label, value, hint, tone, onClick, className, ...props }: ReadoutProps) {
  const body = (
    <>
      <span className="flex items-center gap-2 text-silk text-muted-foreground">
        {tone ? (
          <span
            aria-hidden="true"
            className={cn('led', tone === 'fault' ? 'led-fault' : 'led-hold')}
          />
        ) : null}
        <span className={cn(onClick && 'border-b border-current')}>{label}</span>
      </span>
      {FIGURE.test(value) ? (
        <Digits value={value} />
      ) : (
        <Glass className="glow px-3 py-1 text-body-strong">{value}</Glass>
      )}
      {hint ? <span className="text-caption text-muted-foreground">{hint}</span> : null}
    </>
  );
  const classes = cn('flex min-w-0 flex-col items-start gap-2 text-left', className);

  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(classes, 'rounded-inset hover:brightness-125')}
      {...props}
    >
      {body}
    </button>
  ) : (
    <div className={classes} {...props}>
      {body}
    </div>
  );
}
