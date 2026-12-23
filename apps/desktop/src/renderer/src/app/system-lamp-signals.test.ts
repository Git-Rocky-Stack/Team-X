import { describe, expect, it } from 'vitest';

import { type SystemLampInputs, deriveSystemLamps } from './system-lamp-signals';

const base: SystemLampInputs = {
  queueUnread: 0,
  runtime: { stateTone: 'default', sessionCount: 0 },
  budget: { configured: false, usedPct: 0, periodKey: '' },
  approvalsPending: 0,
  approvalsNewestId: null,
  meetingsActive: 0,
  acked: {},
};

describe('deriveSystemLamps', () => {
  it('quiet system: every lamp present, unlit, nothing blinking', () => {
    const lamps = deriveSystemLamps(base);
    expect(lamps.map((t) => t.id)).toEqual(['que', 'gguf', 'budg', 'appr', 'mtg']);
    expect(lamps.every((t) => !t.alert)).toBe(true);
    expect(lamps.find((t) => t.id === 'que')?.tone).toBe('off');
  });

  it('queue + meetings light their tones', () => {
    const lamps = deriveSystemLamps({ ...base, queueUnread: 3, meetingsActive: 1 });
    expect(lamps.find((t) => t.id === 'que')?.tone).toBe('hold');
    expect(lamps.find((t) => t.id === 'mtg')?.tone).toBe('live');
  });

  it('runtime warning tone is hold, no alert', () => {
    const lamp = deriveSystemLamps({
      ...base,
      runtime: { stateTone: 'warning', sessionCount: 0 },
    }).find((t) => t.id === 'gguf');
    expect(lamp?.tone).toBe('hold');
    expect(lamp?.alert).toBeUndefined();
  });

  it('runtime accent tone is live, no alert', () => {
    const lamp = deriveSystemLamps({
      ...base,
      runtime: { stateTone: 'accent', sessionCount: 1 },
    }).find((t) => t.id === 'gguf');
    expect(lamp?.tone).toBe('live');
    expect(lamp?.alert).toBeUndefined();
  });

  it('runtime default + active sessions is go', () => {
    const running = deriveSystemLamps({
      ...base,
      runtime: { stateTone: 'default', sessionCount: 2 },
    }).find((t) => t.id === 'gguf');
    expect(running?.tone).toBe('go');
    const idle = deriveSystemLamps({
      ...base,
      runtime: { stateTone: 'default', sessionCount: 0 },
    }).find((t) => t.id === 'gguf');
    expect(idle?.tone).toBe('off');
  });

  it('runtime danger blinks until acked, then burns steady', () => {
    const hot = { ...base, runtime: { stateTone: 'danger' as const, sessionCount: 2 } };
    const blinking = deriveSystemLamps(hot).find((t) => t.id === 'gguf');
    expect(blinking).toMatchObject({ tone: 'fault', alert: true, acknowledged: false });
    const fp = blinking?.fingerprint as string;
    const acked = deriveSystemLamps({ ...hot, acked: { gguf: fp } }).find((t) => t.id === 'gguf');
    expect(acked).toMatchObject({ alert: true, acknowledged: true });
  });

  it('budget thresholds: 80% holds, 100% warns+alerts, new period re-alerts', () => {
    const b = (usedPct: number, periodKey = 'p1') => ({
      ...base,
      budget: { configured: true, usedPct, periodKey },
    });
    expect(deriveSystemLamps(b(50)).find((t) => t.id === 'budg')?.tone).toBe('go');
    expect(deriveSystemLamps(b(85)).find((t) => t.id === 'budg')?.tone).toBe('hold');
    const over = deriveSystemLamps(b(110)).find((t) => t.id === 'budg');
    expect(over).toMatchObject({ tone: 'fault', alert: true });
    // ack p1, then a NEW period over-budget must re-blink
    const ackedP1 = { budg: over?.fingerprint as string };
    const p2 = deriveSystemLamps({ ...b(110, 'p2'), acked: ackedP1 }).find((t) => t.id === 'budg');
    expect(p2?.acknowledged).toBe(false);
  });

  it('new approval re-alerts after an earlier ack', () => {
    const one = { ...base, approvalsPending: 1, approvalsNewestId: 'a1' };
    const first = deriveSystemLamps(one).find((t) => t.id === 'appr');
    expect(first).toMatchObject({ tone: 'hold', alert: true });
    const acked = { appr: first?.fingerprint as string };
    expect(deriveSystemLamps({ ...one, acked }).find((t) => t.id === 'appr')?.acknowledged).toBe(
      true,
    );
    const two = { ...base, approvalsPending: 2, approvalsNewestId: 'a2', acked };
    expect(deriveSystemLamps(two).find((t) => t.id === 'appr')?.acknowledged).toBe(false);
  });
});
