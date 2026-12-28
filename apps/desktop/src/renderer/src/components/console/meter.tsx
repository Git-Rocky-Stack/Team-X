import { type CSSProperties, useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

export type MeterZone = 'g' | 'a' | 'r';

export interface MeterSegment {
  lit: boolean;
  zone: MeterZone;
}

const GREEN_CEIL = 0.6;
const AMBER_CEIL = 0.85;
/** Settles 99% of a step within 300ms, like a studio level meter. */
const TAU_MS = 65;

// A stalled source (NaN, Infinity) reads as a dark meter, and lets the needle loop end.
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** A bad `segments` prop (Infinity, 1e9) degrades to a wide meter instead of freezing the renderer. */
const MAX_SEGMENTS = 64;
const sanitizeCount = (count: number) =>
  Number.isFinite(count) ? Math.min(MAX_SEGMENTS, Math.max(0, Math.floor(count))) : 0;

/** Zone banding shared by the segments and the spoken value. */
const zoneAt = (position: number): MeterZone =>
  position <= GREEN_CEIL ? 'g' : position <= AMBER_CEIL ? 'a' : 'r';

/** Which segments are lit, and in which zone. */
export function segmentStates(value: number, count: number): MeterSegment[] {
  const n = sanitizeCount(count);
  const litCount = Math.round(clamp01(value) * n);
  return Array.from({ length: n }, (_, i) => ({
    lit: i < litCount,
    zone: zoneAt((i + 1) / n),
  }));
}

/** One integration step of the meter needle toward `target` over `dtMs`. */
export function ballisticsStep(current: number, target: number, dtMs: number): number {
  if (current === target) return current;
  // A frame can start before the timestamp taken when it was scheduled; never step backwards.
  const alpha = 1 - Math.exp(-Math.max(0, dtMs) / TAU_MS);
  const next = current + (target - current) * alpha;
  return Math.abs(next - target) < 0.001 ? target : next;
}

function useBallistics(target: number): number {
  const [displayed, setDisplayed] = useState(() => clamp01(target));
  const displayedRef = useRef(displayed);
  displayedRef.current = displayed;

  useEffect(() => {
    const goal = clamp01(target);
    if (displayedRef.current === goal) return;
    // The CSS reduced-motion block cannot reach this loop, so the needle snaps here.
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setDisplayed(goal);
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      const next = ballisticsStep(displayedRef.current, goal, dt);
      setDisplayed(next);
      if (next !== goal) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);

  return displayed;
}

interface MeterProps {
  /** The real signal, 0 to 1. Never mount a meter without live data behind it. */
  value: number;
  segments?: number;
  /**
   * `level` runs green, amber, red by position: a high reading matters.
   * `progress` stays blue: fuller is simply further along.
   */
  variant?: 'level' | 'progress';
  /** Accessible name, e.g. "Budget used". */
  label: string;
  className?: string;
}

const ZONE_COLOR: Record<MeterZone, string> = {
  g: 'var(--meter-go)',
  a: 'var(--meter-hold)',
  r: 'var(--meter-fault)',
};
const PROGRESS_COLOR = 'var(--meter-progress)';
const ZONE_WORD: Record<MeterZone, string> = { g: 'normal', a: 'high', r: 'critical' };

/** Segmented bargraph behind glass. */
export function Meter({ value, segments = 24, variant = 'level', label, className }: MeterProps) {
  const cells = segmentStates(useBallistics(value), segments);
  // Announce the real signal, never the moving needle. The zone comes from the
  // same quantized tip the segments use, so the two cannot disagree.
  const real = clamp01(value);
  const percent = Math.round(real * 100);
  const litCount = Math.round(real * cells.length);
  const zone = litCount > 0 ? zoneAt(litCount / cells.length) : 'g';
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={
        variant === 'progress' ? `${percent}% complete` : `${percent}%, ${ZONE_WORD[zone]}`
      }
      className={cn('meter', className)}
    >
      {cells.map((cell, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional by definition
          key={index}
          className={cn('meter-segment', cell.lit && 'meter-segment-on')}
          style={
            {
              '--segment': variant === 'progress' ? PROGRESS_COLOR : ZONE_COLOR[cell.zone],
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
