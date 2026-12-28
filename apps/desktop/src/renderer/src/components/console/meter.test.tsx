/** @vitest-environment jsdom */
import './test-setup';

import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Meter } from './meter';

describe('Meter render', () => {
  it('renders an accessible meter with the requested segment count', () => {
    const { container, getByRole } = render(
      <Meter value={0.5} segments={12} label="Token throughput" />,
    );
    const meter = getByRole('meter', { name: 'Token throughput' });
    expect(meter).toHaveAttribute('aria-valuenow', '50');
    expect(container.querySelectorAll('.meter-segment')).toHaveLength(12);
  });

  it('announces the zone band via aria-valuetext', () => {
    const { getByRole } = render(<Meter value={0.72} label="VRAM" />);
    expect(getByRole('meter')).toHaveAttribute('aria-valuetext', '72%, high');
  });

  it('announced zone matches the rendered tip at band boundaries', () => {
    // 0.604 rounds to 60%, but the settled tip lights segment 10 of 16, 0.625
    // (amber). The announcement must agree with what sighted users see, not
    // with the rounded percentage.
    const { getByRole } = render(<Meter value={0.604} segments={16} label="Load" />);
    expect(getByRole('meter')).toHaveAttribute('aria-valuetext', '60%, high');
  });

  it('prefers-reduced-motion snaps the needle — no rAF sweep', () => {
    type FrameRequestCallback = (time: number) => void;
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({ matches: true, media: '(prefers-reduced-motion: reduce)' }),
    );
    try {
      const { container, rerender } = render(<Meter value={0} segments={10} label="Load" />);
      rerender(<Meter value={1} segments={10} label="Load" />);
      // Snapped synchronously: every segment lit, and no frame was scheduled.
      expect(container.querySelectorAll('.meter-segment-on')).toHaveLength(10);
      expect(frames).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('ballistics: the needle converges to a changed target and the loop stops', () => {
    // Local alias for the DOM-lib rAF callback type — eslint's no-undef
    // can't resolve TS lib globals, so referencing the global name directly
    // is a lint error here.
    type FrameRequestCallback = (time: number) => void;
    // Drive the rAF loop by hand: queued callbacks + a manual clock.
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    let clock = 0;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => clock);

    try {
      const { container, rerender } = render(<Meter value={0} segments={10} label="Load" />);
      // At rest on the goal: the effect early-returns, no frame scheduled.
      expect(frames).toHaveLength(0);
      expect(container.querySelectorAll('.meter-segment-on')).toHaveLength(0);

      rerender(<Meter value={1} segments={10} label="Load" />);
      expect(frames.length).toBeGreaterThan(0);

      // TAU 65ms ⇒ snap-to-target within ~30 16ms steps; 40 is headroom.
      for (let i = 0; i < 40 && frames.length > 0; i++) {
        const tick = frames.shift() as FrameRequestCallback;
        clock += 16;
        act(() => tick(clock));
      }

      // Loop terminated (no re-scheduled frame) and every segment is lit.
      expect(frames).toHaveLength(0);
      expect(container.querySelectorAll('.meter-segment-on')).toHaveLength(10);
    } finally {
      vi.unstubAllGlobals();
      nowSpy.mockRestore();
    }
  });

  it('colours a level by position and progress in one colour', () => {
    const litColors = (variant: 'level' | 'progress') => {
      const { container, unmount } = render(
        <Meter value={0.95} segments={16} variant={variant} label="Budget used" />,
      );
      const colors = [...container.querySelectorAll<HTMLElement>('.meter-segment-on')].map(
        (segment) => segment.style.getPropertyValue('--segment'),
      );
      unmount();
      return new Set(colors).size;
    };
    // A high level matters; being almost done is not a warning.
    expect(litColors('level')).toBe(3);
    expect(litColors('progress')).toBe(1);
  });

  it('reads progress as a share done', () => {
    const { getByRole } = render(<Meter value={0.95} variant="progress" label="Goal progress" />);
    expect(getByRole('meter')).toHaveAttribute('aria-valuetext', '95% complete');
  });
});
