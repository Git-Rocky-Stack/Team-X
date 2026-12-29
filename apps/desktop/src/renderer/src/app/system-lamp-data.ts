import { useEffect, useMemo, useState } from 'react';

import {
  BOARD_QUEUE_READ_STATE_EVENT,
  type BoardQueueReadStateEventDetail,
} from './board-queue-read-state-events.js';
import {
  type BoardQueueReadState,
  QUEUE_STORAGE_PREFIX,
  isItemUnread,
  makeBoardUnreadItems,
  readQueueState,
} from './board-queue-unread.js';
import type { SystemLampInputs } from './system-lamp-signals.js';
import { useDueReminders } from './use-due-reminders.js';

import { summarizeRuntimeOperationsForDashboard } from '@/features/dashboard/runtime-operations-projections.js';
import { useApprovals } from '@/hooks/use-approvals.js';
import { useBudgetOverview } from '@/hooks/use-budgets.js';
import { useThreadList } from '@/hooks/use-chat.js';
import { useMeetings } from '@/hooks/use-meetings.js';
import { useRuntimeOperations } from '@/hooks/use-runtime-operations.js';
import { useTickets } from '@/hooks/use-tickets.js';
import { useAppStore } from '@/store/app-store.js';

function useBoardQueueUnread(companyId: string | null): number {
  const { data: threads = [] } = useThreadList(companyId);
  const { data: tickets = [] } = useTickets(companyId);
  const [readState, setReadState] = useState<BoardQueueReadState>(() => readQueueState(companyId));
  const { reminders } = useDueReminders(companyId, readState);

  useEffect(() => {
    setReadState(readQueueState(companyId));
  }, [companyId]);

  // `storage` reports writes from other windows, the custom event those from this one.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key.startsWith(QUEUE_STORAGE_PREFIX)) {
        setReadState(readQueueState(companyId));
      }
    }
    function onReadStateChanged(event: Event) {
      if (companyId === null) return;
      const detail = (event as CustomEvent<BoardQueueReadStateEventDetail>).detail;
      if (detail?.companyId === companyId) {
        setReadState(readQueueState(companyId));
      }
    }
    window.addEventListener('storage', onStorage);
    window.addEventListener(BOARD_QUEUE_READ_STATE_EVENT, onReadStateChanged);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(BOARD_QUEUE_READ_STATE_EVENT, onReadStateChanged);
    };
  }, [companyId]);

  return useMemo(() => {
    const items = makeBoardUnreadItems(threads, tickets, reminders);
    return items.filter((item) => isItemUnread(item, readState)).length;
  }, [threads, tickets, reminders, readState]);
}

function budgetPeriodKey(period: string, periodStartAt: number): string {
  return `${period}:${periodStartAt}`;
}

/** Identifies what the Approvals lamp is about, so a newer request blinks again after an earlier one was seen. */
function newestPendingApprovalId(
  approvals: { id: string; status: string; createdAt: number }[],
): string | null {
  let newest: { id: string; createdAt: number } | null = null;
  for (const item of approvals) {
    if (item.status !== 'pending') continue;
    if (newest === null || item.createdAt > newest.createdAt) {
      newest = { id: item.id, createdAt: item.createdAt };
    }
  }
  return newest?.id ?? null;
}

export interface SystemLampData {
  inputs: SystemLampInputs;
  setActiveView: ReturnType<typeof useAppStore.getState>['setActiveView'];
  acknowledgeLamp: ReturnType<typeof useAppStore.getState>['acknowledgeLamp'];
}

/**
 * Everything the system lamps are derived from. While data loads or no company
 * is open each part reads as calm: a lamp only ever blinks on a real signal.
 */
export function useSystemLampData(): SystemLampData {
  const companyId = useAppStore((state) => state.companyId);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const acknowledgeLamp = useAppStore((state) => state.acknowledgeLamp);
  const acked = useAppStore((state) => state.ackedLamps);

  const queueUnread = useBoardQueueUnread(companyId);

  const { data: runtimeSnapshot } = useRuntimeOperations(companyId);
  const runtimeSummary = useMemo(
    () => summarizeRuntimeOperationsForDashboard(runtimeSnapshot),
    [runtimeSnapshot],
  );

  const { data: budgetOverview } = useBudgetOverview(companyId);
  const { data: approvals = [] } = useApprovals(companyId);
  const { data: meetings = [] } = useMeetings(companyId);

  const inputs = useMemo<SystemLampInputs>(() => {
    const configured = (budgetOverview?.activePolicyCount ?? 0) > 0;
    // Worst-case band from the overview's authoritative alert counts.
    const usedPct =
      (budgetOverview?.exceededCount ?? 0) > 0
        ? 100
        : (budgetOverview?.warningCount ?? 0) > 0
          ? 80
          : 0;
    const cannotCountAll = (budgetOverview?.policySummaries ?? []).some(
      ({ enabled, unpricedRunCount }) => enabled && unpricedRunCount > 0,
    );
    const periodKey = budgetOverview
      ? budgetPeriodKey(budgetOverview.period, budgetOverview.periodStartAt)
      : '';

    const pendingApprovals = approvals.filter((item) => item.status === 'pending');

    return {
      queueUnread,
      runtime: {
        stateTone: runtimeSummary.stateTone,
        sessionCount: runtimeSummary.sessionCount,
      },
      budget: { configured, usedPct, periodKey, cannotCountAll },
      approvalsPending: pendingApprovals.length,
      approvalsNewestId: newestPendingApprovalId(approvals),
      meetingsActive: meetings.filter((meeting) => meeting.status === 'active').length,
      acked,
    };
  }, [queueUnread, runtimeSummary, budgetOverview, approvals, meetings, acked]);

  return { inputs, setActiveView, acknowledgeLamp };
}
