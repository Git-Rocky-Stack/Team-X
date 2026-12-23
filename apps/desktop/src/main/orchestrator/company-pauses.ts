/**
 * Which workspaces start no new work, and why.
 *
 * The reasons are kept apart, so that ending a meeting does not lift a budget
 * pause. A workspace works again when its last reason ends.
 */

import type {
  CompanyPausedPayload,
  CompanyResumedPayload,
  CompanyStatus,
  EventType,
  PauseReason,
} from '@team-x/shared-types';

import type { EventBus } from './event-bus.js';

/**
 * The status that shows while several reasons hold, first match wins. A person's
 * pause comes first: after a restart it can only be read from this status, while
 * a meeting and a budget can be looked up.
 */
const STATUS_OF_REASON: ReadonlyArray<readonly [PauseReason, CompanyStatus]> = [
  ['person', 'paused'],
  ['meeting', 'meeting'],
  ['budget', 'budget-paused'],
];

export interface CompanyPauses {
  pause(companyId: string, reason: PauseReason): void;
  resume(companyId: string, reason: PauseReason): void;
  /** Sets the reasons that held before a restart. Announces nothing: nothing changed. */
  restore(companyId: string, reasons: readonly PauseReason[]): void;
  /** The reasons that hold now, the one to show first. Empty when the workspace works. */
  reasonsFor(companyId: string): PauseReason[];
  turnStarted(companyId: string): void;
  turnFinished(companyId: string): void;
  /** Resolves when no turn of this workspace is running. */
  drained(companyId: string): Promise<void>;
}

export interface CompanyPausesDeps {
  bus: Pick<EventBus, 'emit'>;
  setStatus(companyId: string, status: CompanyStatus): void;
  /** Called after a reason began or ended. */
  onChange(companyId: string): void;
}

export function createCompanyPauses({
  bus,
  setStatus,
  onChange,
}: CompanyPausesDeps): CompanyPauses {
  const reasonsByCompany = new Map<string, Set<PauseReason>>();
  const runningTurns = new Map<string, number>();
  const drainWaiters = new Map<string, Array<() => void>>();

  const reasonsFor = (companyId: string): PauseReason[] =>
    STATUS_OF_REASON.map(([reason]) => reason).filter((reason) =>
      reasonsByCompany.get(companyId)?.has(reason),
    );

  function store(companyId: string, reasons: Set<PauseReason>): void {
    if (reasons.size === 0) reasonsByCompany.delete(companyId);
    else reasonsByCompany.set(companyId, reasons);
    const shown = STATUS_OF_REASON.find(([reason]) => reasons.has(reason));
    setStatus(companyId, shown ? shown[1] : 'running');
  }

  function announce(type: EventType, companyId: string, reason: PauseReason): void {
    try {
      bus.emit<CompanyPausedPayload | CompanyResumedPayload>({
        type,
        companyId,
        actorId: 'orchestrator',
        actorKind: 'orchestrator',
        payload: { companyId, reason, reasons: reasonsFor(companyId) },
      });
    } catch (err) {
      console.error(`[orchestrator] ${type} could not be announced for company=${companyId}:`, err);
    }
  }

  return {
    pause(companyId, reason) {
      const reasons = new Set(reasonsFor(companyId));
      if (reasons.has(reason)) return;
      store(companyId, reasons.add(reason));
      announce('company.paused', companyId, reason);
      onChange(companyId);
    },

    resume(companyId, reason) {
      const reasons = new Set(reasonsFor(companyId));
      if (!reasons.delete(reason)) return;
      store(companyId, reasons);
      announce('company.resumed', companyId, reason);
      onChange(companyId);
    },

    restore: (companyId, reasons) => store(companyId, new Set(reasons)),
    reasonsFor,

    turnStarted(companyId) {
      runningTurns.set(companyId, (runningTurns.get(companyId) ?? 0) + 1);
    },

    turnFinished(companyId) {
      const left = (runningTurns.get(companyId) ?? 1) - 1;
      if (left > 0) {
        runningTurns.set(companyId, left);
        return;
      }
      runningTurns.delete(companyId);
      for (const resolve of drainWaiters.get(companyId) ?? []) resolve();
      drainWaiters.delete(companyId);
    },

    drained(companyId) {
      if (!runningTurns.has(companyId)) return Promise.resolve();
      return new Promise((resolve) => {
        drainWaiters.set(companyId, [...(drainWaiters.get(companyId) ?? []), resolve]);
      });
    },
  };
}
