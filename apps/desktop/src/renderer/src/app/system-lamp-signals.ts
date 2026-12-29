import type { LampSpec } from '@/components/console';
import type { ActiveView } from '@/store/app-store';

/**
 * What the five system lamps show, derived from live signals.
 *
 * An alert carries a fingerprint of its instance (which budget period, which
 * approval). It counts as acknowledged only while the stored fingerprint
 * matches, so a warning that clears and comes back blinks again.
 */

/** Lamp and the fingerprint of its current alert. */
export type SystemLamp = LampSpec & { fingerprint?: string };

export interface SystemLampInputs {
  /** board-queue unread count */
  queueUnread: number;
  /** runtime posture from useRuntimeOperations */
  runtime: { stateTone: 'default' | 'accent' | 'warning' | 'danger'; sessionCount: number };
  /** budget posture from useBudgetOverview */
  budget: { configured: boolean; usedPct: number; periodKey: string; cannotCountAll: boolean };
  /** pending approvals count */
  approvalsPending: number;
  /** id of the newest pending approval ; a new one blinks again */
  approvalsNewestId: string | null;
  /** active meeting count from useMeetings */
  meetingsActive: number;
  /** Lamp id to acknowledged fingerprint. */
  acked: Record<string, string>;
}

export function deriveSystemLamps(inputs: SystemLampInputs): SystemLamp[] {
  const ackState = (id: string, fingerprint: string) => ({
    fingerprint,
    alert: true,
    acknowledged: inputs.acked[id] === fingerprint,
  });

  const que: SystemLamp = {
    id: 'que',
    label: 'Queue',
    tone: inputs.queueUnread > 0 ? 'hold' : 'off',
  };

  const r = inputs.runtime;
  const gguf: SystemLamp =
    r.stateTone === 'danger'
      ? { id: 'gguf', label: 'Models', tone: 'fault', ...ackState('gguf', `gguf:${r.stateTone}`) }
      : {
          id: 'gguf',
          label: 'Models',
          tone:
            r.stateTone === 'warning'
              ? 'hold'
              : r.stateTone === 'accent'
                ? 'live'
                : r.sessionCount > 0
                  ? 'go'
                  : 'off',
        };

  const b = inputs.budget;
  const budg: SystemLamp = !b.configured
    ? { id: 'budg', label: 'Budget', tone: 'off' }
    : b.usedPct >= 100
      ? {
          id: 'budg',
          label: 'Budget',
          tone: 'fault',
          ...ackState('budg', `budg:${b.periodKey}:over`),
        }
      : { id: 'budg', label: 'Budget', tone: b.usedPct >= 80 || b.cannotCountAll ? 'hold' : 'go' };

  const appr: SystemLamp =
    inputs.approvalsPending > 0
      ? {
          id: 'appr',
          label: 'Approvals',
          tone: 'hold',
          ...ackState('appr', `appr:${inputs.approvalsNewestId ?? inputs.approvalsPending}`),
        }
      : { id: 'appr', label: 'Approvals', tone: 'off' };

  const mtg: SystemLamp = {
    id: 'mtg',
    label: 'Meetings',
    tone: inputs.meetingsActive > 0 ? 'live' : 'off',
  };

  return [que, gguf, budg, appr, mtg];
}

/** The view each lamp reports on. */
export const LAMP_DESTINATION: Record<string, ActiveView> = {
  que: 'tickets',
  gguf: 'autonomy',
  budg: 'autonomy',
  appr: 'autonomy',
  mtg: 'meetings',
};
