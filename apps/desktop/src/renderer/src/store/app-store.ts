import type { DashboardEvent } from '@team-x/shared-types';
import { create } from 'zustand';

import { type EmployeeLiveState, type Turns, applyTurnEvent, clearFailure } from './turns.js';

export type { EmployeeLiveState } from './turns.js';

/** Options for opening a thread from the thread list. */
export interface OpenThreadOpts {
  threadId: string;
  isAgentThread: boolean;
  employeeId: string | null;
  /**
   * True when the thread belongs to the M31 system pseudo-employee. The
   * drawer switches to the read-only Copilot step-transcript layout and
   * hides the composer. Defaults to false so existing callers keep the
   * employee-DM / agent-thread behaviour unchanged.
   */
  isCopilotThread?: boolean;
}

/** Top-level view tab in the cockpit. Phase 3 enables all tabs. */
export type ActiveView =
  | 'dashboard'
  | 'autonomy'
  | 'org'
  | 'projects'
  | 'tickets'
  | 'meetings'
  | 'chat'
  | 'files'
  | 'telemetry'
  | 'audit'
  | 'models'
  | 'user-guide'
  | 'settings';

export type SettingsSectionFocus =
  | 'providers'
  | 'extensions'
  | 'memory'
  | 'portability'
  | 'enhanced-ai';

/** Dashboard inner subview tabs. */
export type DashboardSubview = 'cards' | 'timeline' | 'stream' | 'floor' | 'commands';

/** Sub-tabs of the Models view (local GGUF subsystem). */
export type ModelsPanel = 'library' | 'discover' | 'endpoints' | 'runtime';

/** Projects inner subview tabs. */
export type ProjectsSubview = 'kanban' | 'goals' | 'schedule';

/** Telemetry inner subview tabs. */
export type TelemetrySubview = 'company' | 'employees' | 'cost';

/** Autonomy inner subview tabs. */
export type AutonomySubview =
  | 'doctor'
  | 'benchmarks'
  | 'improvement'
  | 'runtimes'
  | 'routines'
  | 'budgets'
  | 'approvals'
  | 'artifacts'
  | 'memory'
  | 'access';

export interface AppState {
  /** Which top-level view is active. */
  activeView: ActiveView;
  /** Which dashboard subview is showing (Cards/Timeline/Stream/Floor). */
  dashboardSubview: DashboardSubview;
  /**
   * Selected Models sub-tab. Held here rather than in the view so that
   * navigating away and back does not drop the operator part-way through
   * configuring hardware — same reasoning as `dashboardSubview`.
   */
  modelsPanel: ModelsPanel;
  /** The employee whose chat drawer is open, or null when closed. */
  selectedEmployeeId: string | null;
  /** Whether the chat drawer is visible. */
  chatOpen: boolean;
  /** The resolved thread id for the currently open chat session. */
  activeThreadId: string | null;
  /** The id of the hardcoded Phase 1 company. Set on first employees.list fetch. */
  companyId: string | null;
  /** What each employee is doing, fed by dashboard events. */
  employeeLive: Readonly<Record<string, EmployeeLiveState>>;
  /** The replies being written now, by thread. */
  turns: Turns;
  /** Whether the thread list is showing in the chat drawer. */
  threadListView: boolean;
  /** True when viewing an employee-to-employee thread (read-only). */
  viewingAgentThread: boolean;
  /**
   * True when viewing a system-agent (Copilot) thread. The drawer
   * renders the M31 step-transcript read-only view with no composer.
   * Mutually exclusive with `viewingAgentThread` — a thread is either
   * employee-to-employee (classic agent thread) or user-to-system-agent.
   */
  viewingCopilotThread: boolean;
  /** Currently selected ticket id for detail panel. */
  activeTicketId: string | null;
  /** Currently selected project id for detail panel. */
  activeProjectId: string | null;
  /** Currently selected goal id for detail panel. */
  activeGoalId: string | null;
  /** The schedule entry whose detail is open. A reminder in the Queue leads to it. */
  activeScheduleItemId: string | null;
  /** Which projects subview is showing (Kanban / Goals). */
  projectsSubview: ProjectsSubview;
  /** Currently selected meeting id for detail panel. */
  activeMeetingId: string | null;
  /** Which telemetry subview is showing (Company / Employees / Cost). */
  telemetrySubview: TelemetrySubview;
  /** Which autonomy subview is showing (Doctor / Benchmarks / Improve / Runtimes / Routines / Budgets / Approvals / Artifacts / Access). */
  autonomySubview: AutonomySubview;
  /** Optional thread focus for the Autonomy > Memory subview. */
  autonomyMemoryThreadId: string | null;
  /**
   * Whether the Copilot sidebar panel is open (Phase 5 — M34).
   * Toggled by `Cmd+Shift+K`, the top-bar Copilot key, and the
   * dashboard widget's "View all" link. Single source of truth shared
   * by all three entry points so the toggle state never drifts.
   */
  copilotSidebarOpen: boolean;
  /** Threads whose reply the user has asked to stop, until it has ended. */
  stoppingThreads: readonly string[];
  /** Optional section to focus when Settings opens. */
  settingsFocusSection: SettingsSectionFocus | null;
  /**
   * A package path another panel has handed to the Portability import field
   * (Paperclip Import's "Review & import in Portability"). Portability takes
   * it into its own field and clears it.
   */
  portabilityImportRef: string | null;
  /** Incremented when another surface needs the Hire dialog to open. */
  hireDialogRequestNonce: number;
  /**
   * Acknowledged system lamps: lamp id → acked alert fingerprint.
   * Session-scoped on purpose — a fresh boot re-presents unresolved
   * warnings so a real condition is never silently dismissed across runs.
   */
  ackedLamps: Record<string, string>;

  setActiveView: (view: ActiveView) => void;
  setCopilotSidebarOpen: (open: boolean) => void;
  setDashboardSubview: (subview: DashboardSubview) => void;
  setModelsPanel: (panel: ModelsPanel) => void;
  setProjectsSubview: (subview: ProjectsSubview) => void;
  setTelemetrySubview: (subview: TelemetrySubview) => void;
  setAutonomySubview: (subview: AutonomySubview) => void;
  setAutonomyMemoryThreadId: (threadId: string | null) => void;
  openAutonomyMemory: (threadId: string | null) => void;
  setActiveProjectId: (projectId: string | null) => void;
  setActiveGoalId: (goalId: string | null) => void;
  setActiveScheduleItemId: (itemId: string | null) => void;
  setSelectedEmployee: (id: string | null) => void;
  setChatOpen: (open: boolean) => void;
  setActiveThreadId: (threadId: string | null) => void;
  setCompanyId: (id: string | null) => void;
  openThreadList: () => void;
  openThread: (opts: OpenThreadOpts) => void;
  setThreadListView: (open: boolean) => void;
  setActiveTicketId: (ticketId: string | null) => void;
  setActiveMeetingId: (meetingId: string | null) => void;
  setSettingsFocusSection: (section: SettingsSectionFocus | null) => void;
  /** Hand a package path to the Portability import and scroll Settings to it. */
  stagePortabilityImport: (packageRef: string) => void;
  clearPortabilityImportRef: () => void;
  openSettingsSection: (section: SettingsSectionFocus) => void;
  requestHireDialog: () => void;
  acknowledgeLamp: (id: string, fingerprint: string) => void;
  setThreadStopping: (threadId: string, stopping: boolean) => void;
  /** Dismiss the employee's last turn failure (the user is trying again). */
  clearEmployeeFailure: (employeeId: string) => void;
  handleDashboardEvent: (event: DashboardEvent) => void;
}

/** The thread whose reply this event ends, or null. */
function endedIn({ type, payload }: DashboardEvent): string | null {
  if (type !== 'work.completed' && type !== 'work.failed') return null;
  return (payload as { threadId?: string } | null)?.threadId ?? null;
}

/** Everything that points into one workspace, let go of when another one opens. */
const NO_SELECTION = {
  selectedEmployeeId: null,
  chatOpen: false,
  activeThreadId: null,
  threadListView: false,
  viewingAgentThread: false,
  viewingCopilotThread: false,
  activeTicketId: null,
  activeProjectId: null,
  activeGoalId: null,
  activeScheduleItemId: null,
  activeMeetingId: null,
  autonomyMemoryThreadId: null,
};

export const useAppStore = create<AppState>((set) => ({
  activeView: 'dashboard',
  dashboardSubview: 'cards',
  modelsPanel: 'library',
  selectedEmployeeId: null,
  chatOpen: false,
  activeThreadId: null,
  companyId: null,
  employeeLive: {},
  turns: {},
  threadListView: false,
  viewingAgentThread: false,
  viewingCopilotThread: false,
  activeTicketId: null,
  activeProjectId: null,
  activeGoalId: null,
  activeScheduleItemId: null,
  projectsSubview: 'kanban',
  activeMeetingId: null,
  telemetrySubview: 'company',
  autonomySubview: 'access',
  autonomyMemoryThreadId: null,
  copilotSidebarOpen: false,
  stoppingThreads: [],
  settingsFocusSection: null,
  portabilityImportRef: null,
  hireDialogRequestNonce: 0,
  ackedLamps: {},

  setCopilotSidebarOpen: (open) => set({ copilotSidebarOpen: open }),

  setActiveView: (view) =>
    set({
      activeView: view,
      activeTicketId: null,
      activeProjectId: null,
      activeGoalId: null,
      activeScheduleItemId: null,
      activeMeetingId: null,
    }),

  setDashboardSubview: (subview) => set({ dashboardSubview: subview }),
  setModelsPanel: (panel) => set({ modelsPanel: panel }),
  setTelemetrySubview: (subview) => set({ telemetrySubview: subview }),
  setAutonomySubview: (subview) => set({ autonomySubview: subview }),
  setAutonomyMemoryThreadId: (threadId) => set({ autonomyMemoryThreadId: threadId }),
  openAutonomyMemory: (threadId) =>
    set({
      ...NO_SELECTION,
      activeView: 'autonomy',
      autonomySubview: 'memory',
      autonomyMemoryThreadId: threadId,
    }),

  setSelectedEmployee: (id) =>
    set({
      selectedEmployeeId: id,
      chatOpen: id !== null,
      activeThreadId: null,
      threadListView: false,
      viewingAgentThread: false,
      viewingCopilotThread: false,
    }),

  setChatOpen: (open) =>
    set((state) => ({
      chatOpen: open,
      selectedEmployeeId: open ? state.selectedEmployeeId : null,
      activeThreadId: open ? state.activeThreadId : null,
      threadListView: open ? state.threadListView : false,
      viewingAgentThread: open ? state.viewingAgentThread : false,
      viewingCopilotThread: open ? state.viewingCopilotThread : false,
    })),

  setActiveThreadId: (threadId) => set({ activeThreadId: threadId }),

  setCompanyId: (id) =>
    set((state) => (state.companyId === id ? state : { ...NO_SELECTION, companyId: id })),

  openThreadList: () =>
    set({
      chatOpen: true,
      threadListView: true,
      selectedEmployeeId: null,
      activeThreadId: null,
      viewingAgentThread: false,
      viewingCopilotThread: false,
    }),

  openThread: ({ threadId, isAgentThread, employeeId, isCopilotThread }) =>
    set({
      activeThreadId: threadId,
      threadListView: false,
      viewingAgentThread: isAgentThread,
      viewingCopilotThread: isCopilotThread ?? false,
      selectedEmployeeId: employeeId,
      chatOpen: true,
    }),

  setThreadListView: (open) => set({ threadListView: open }),

  setActiveTicketId: (ticketId) => set({ activeTicketId: ticketId }),
  setActiveMeetingId: (meetingId) => set({ activeMeetingId: meetingId }),
  setSettingsFocusSection: (section) => set({ settingsFocusSection: section }),
  stagePortabilityImport: (packageRef) =>
    set({ portabilityImportRef: packageRef, settingsFocusSection: 'portability' }),
  clearPortabilityImportRef: () => set({ portabilityImportRef: null }),
  openSettingsSection: (section) =>
    set({
      activeView: 'settings',
      settingsFocusSection: section,
      activeTicketId: null,
      activeProjectId: null,
      activeGoalId: null,
      activeScheduleItemId: null,
      activeMeetingId: null,
    }),
  requestHireDialog: () =>
    set((state) => ({
      hireDialogRequestNonce: state.hireDialogRequestNonce + 1,
    })),

  acknowledgeLamp: (id, fingerprint) =>
    set((state) => ({
      ackedLamps: { ...state.ackedLamps, [id]: fingerprint },
    })),

  setThreadStopping: (threadId, stopping) =>
    set(({ stoppingThreads }) => {
      const others = stoppingThreads.filter((id) => id !== threadId);
      return { stoppingThreads: stopping ? [...others, threadId] : others };
    }),

  clearEmployeeFailure: (employeeId) => set((state) => clearFailure(state, employeeId)),

  setProjectsSubview: (subview) => set({ projectsSubview: subview, activeScheduleItemId: null }),
  setActiveProjectId: (projectId) => set({ activeProjectId: projectId }),
  setActiveGoalId: (goalId) => set({ activeGoalId: goalId }),
  setActiveScheduleItemId: (itemId) => set({ activeScheduleItemId: itemId }),

  handleDashboardEvent: (event) =>
    set((state) => {
      const ended = endedIn(event);
      const wasStopping = ended !== null && state.stoppingThreads.includes(ended);
      const { turns, employeeLive } = applyTurnEvent(state, event, wasStopping);
      if (!wasStopping) return { turns, employeeLive };
      const stoppingThreads = state.stoppingThreads.filter((id) => id !== ended);
      return { turns, employeeLive, stoppingThreads };
    }),
}));
