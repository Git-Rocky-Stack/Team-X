import { Suspense, lazy, useEffect, useRef, useState } from 'react';

import { AppLayout } from './app/layout.js';
import { ErrorBoundary } from './components/error-boundary.js';
import { ChatDrawer } from './features/chat/chat-drawer.js';
import { CommandPalette } from './features/command/command-palette.js';
import { CopilotSidebar } from './features/copilot/copilot-sidebar.js';
import { DashboardSubtabs } from './features/dashboard/dashboard-subtabs.js';
import { MissionControlDashboard } from './features/dashboard/mission-control-dashboard.js';
import { HireDialog } from './features/hire/hire-dialog.js';

import { ViewState } from '@/components/console/index.js';
import { useActiveCompany } from '@/hooks/use-active-company.js';
import { useDashboardEvents } from '@/hooks/use-dashboard-events.js';
import { useEmployees } from '@/hooks/use-employees.js';
import { useEventRefresh } from '@/hooks/use-event-refresh.js';
import { type ActiveView, useAppStore } from '@/store/app-store.js';

/**
 * Every destination except the default dashboard loads on first visit
 * (audit 2026-10-07 P2-2): the renderer used to ship as one 3.5 MB entry
 * that parsed every view before the first paint. Each view becomes its own
 * chunk, fetched from the local app bundle the first time it is shown.
 */
const AuditView = lazy(() =>
  import('./features/audit/audit-view.js').then((m) => ({ default: m.AuditView })),
);
const AutonomyView = lazy(() =>
  import('./features/autonomy/autonomy-view.js').then((m) => ({ default: m.AutonomyView })),
);
const ChatView = lazy(() =>
  import('./features/chat/chat-view.js').then((m) => ({ default: m.ChatView })),
);
const CommandsView = lazy(() =>
  import('./features/dashboard/commands-view.js').then((m) => ({ default: m.CommandsView })),
);
const FloorView = lazy(() =>
  import('./features/dashboard/floor-view.js').then((m) => ({ default: m.FloorView })),
);
const MeetingsView = lazy(() =>
  import('./features/meetings/meetings-view.js').then((m) => ({ default: m.MeetingsView })),
);
const ModelsView = lazy(() =>
  import('./features/models/models-view.js').then((m) => ({ default: m.ModelsView })),
);
const OrgChartView = lazy(() =>
  import('./features/orgchart/org-chart-view.js').then((m) => ({ default: m.OrgChartView })),
);
const ProjectsView = lazy(() =>
  import('./features/projects/projects-view.js').then((m) => ({ default: m.ProjectsView })),
);
const SettingsView = lazy(() =>
  import('./features/settings/settings-view.js').then((m) => ({ default: m.SettingsView })),
);
const StreamView = lazy(() =>
  import('./features/dashboard/stream-view.js').then((m) => ({ default: m.StreamView })),
);
const TelemetryView = lazy(() =>
  import('./features/telemetry/telemetry-view.js').then((m) => ({ default: m.TelemetryView })),
);
const TicketsView = lazy(() =>
  import('./features/tickets/tickets-view.js').then((m) => ({ default: m.TicketsView })),
);
const TimelineView = lazy(() =>
  import('./features/dashboard/timeline-view.js').then((m) => ({ default: m.TimelineView })),
);
const UserGuideView = lazy(() =>
  import('./features/user-guide/user-guide-view.js').then((m) => ({ default: m.UserGuideView })),
);
const VaultView = lazy(() =>
  import('./features/vault/vault-view.js').then((m) => ({ default: m.VaultView })),
);

/** Views that are not about one workspace, and stay as they are when it changes. */
const APP_WIDE_VIEWS: ReadonlySet<ActiveView> = new Set(['models', 'settings', 'user-guide']);

const viewLoading = (
  <div className="rack">
    <ViewState state="loading" title="Opening the view" testId="view-loading" />
  </div>
);

/**
 * Root application component. Phase 3 expands routing to all top-level
 * tabs and dashboard subviews (Cards / Timeline / Stream / Floor).
 */
export default function App() {
  useDashboardEvents();
  useEventRefresh();

  const companyId = useAppStore((s) => s.companyId);
  const activeView = useAppStore((s) => s.activeView);
  const dashboardSubview = useAppStore((s) => s.dashboardSubview);
  const copilotSidebarOpen = useAppStore((s) => s.copilotSidebarOpen);
  const setCopilotSidebarOpen = useAppStore((s) => s.setCopilotSidebarOpen);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const hireDialogRequestNonce = useAppStore((s) => s.hireDialogRequestNonce);
  const [hireOpen, setHireOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const autoOpenedUserGuideRef = useRef<Set<string>>(new Set());

  const activeCompany = useActiveCompany();

  // Global keybindings (mounted once at the shell root so the shortcuts
  // work from any view):
  //   - `Cmd/Ctrl+K`        → toggle the command palette (M30).
  //   - `Cmd/Ctrl+Shift+K`  → toggle the Copilot sidebar (M34).
  //
  // Both share the K key so a single handler dispatches based on the
  // `shiftKey` modifier. Radix's Dialog already closes on Esc — no
  // additional handler needed for dismissal.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // Only the K key with the platform meta modifier triggers either shortcut.
      if (event.key !== 'k' && event.key !== 'K') return;
      const isMac = /Mac|iPod|iPhone|iPad/i.test(navigator.platform);
      const modifier = isMac ? event.metaKey : event.ctrlKey;
      if (!modifier) return;

      // Don't hijack Cmd/Ctrl+K (or Shift variant) when focus is inside
      // another dialog (e.g. the Hire dialog). Radix dialogs render
      // inside a portal with role="dialog" — climb from the focused
      // element and bail if we find one. The Copilot sidebar is itself
      // a Radix Sheet (also role="dialog"), so its own toggle key
      // presses must still fire — we check the `data-copilot-sidebar-root`
      // marker first and let those through.
      const target = event.target as HTMLElement | null;
      const inCopilotSidebar = target?.closest('[data-copilot-sidebar-root]');
      if (!inCopilotSidebar && target?.closest('[role="dialog"]')) {
        return;
      }

      event.preventDefault();
      if (event.shiftKey) {
        setCopilotSidebarOpen(!copilotSidebarOpen);
      } else {
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [copilotSidebarOpen, setCopilotSidebarOpen]);

  const { data: employees = [], isLoading, isError, refetch } = useEmployees(companyId);

  useEffect(() => {
    if (hireDialogRequestNonce <= 0) return;
    setHireOpen(true);
  }, [hireDialogRequestNonce]);

  useEffect(() => {
    if (!activeCompany) return;
    const welcomeDismissedAt = activeCompany.settings?.userGuide?.welcomeDismissedAt;
    if (typeof welcomeDismissedAt === 'string' && welcomeDismissedAt.length > 0) return;
    if (autoOpenedUserGuideRef.current.has(activeCompany.id)) return;
    autoOpenedUserGuideRef.current.add(activeCompany.id);
    setActiveView('user-guide');
  }, [activeCompany, setActiveView]);

  function renderDashboard() {
    // Commands subview bypasses the loading/empty-state guards — it
    // reads from `command_history` (M30) which is valuable even before
    // the first employee is hired, and has its own loading/empty UI.
    if (dashboardSubview === 'commands') {
      return <CommandsView companyId={companyId} />;
    }

    switch (dashboardSubview) {
      case 'timeline':
        return <TimelineView companyId={companyId} employees={employees} />;
      case 'stream':
        return <StreamView employees={employees} />;
      case 'floor':
        return <FloorView employees={employees} />;
      default:
        return (
          <MissionControlDashboard
            companyId={companyId}
            company={activeCompany}
            employees={employees}
            isLoading={isLoading}
            isError={isError}
            onRetry={() => refetch()}
          />
        );
    }
  }

  // A half-filled form names people and goals of its own workspace, so it must not outlive it.
  const viewScope = APP_WIDE_VIEWS.has(activeView) ? 'app' : companyId;
  const viewKey = `${viewScope}:${activeView}:${dashboardSubview}`;

  function renderContent() {
    switch (activeView) {
      case 'dashboard':
        return (
          <div className="rack">
            <DashboardSubtabs />
            {/* Inner boundary keeps the subtabs mounted while a subview loads. */}
            <Suspense fallback={viewLoading}>{renderDashboard()}</Suspense>
          </div>
        );
      case 'autonomy':
        return <AutonomyView company={activeCompany} companyId={companyId} />;
      case 'tickets':
        return <TicketsView companyId={companyId} employees={employees} />;
      case 'org':
        return <OrgChartView companyId={companyId} />;
      case 'projects':
        return <ProjectsView companyId={companyId} employees={employees} />;
      case 'meetings':
        return <MeetingsView companyId={companyId} employees={employees} />;
      case 'chat':
        return <ChatView companyId={companyId} employees={employees} />;
      case 'files':
        return <VaultView companyId={companyId} />;
      case 'telemetry':
        return <TelemetryView />;
      case 'audit':
        return <AuditView companyId={companyId} employees={employees} />;
      case 'models':
        return (
          <ErrorBoundary componentName="ModelsView">
            <ModelsView />
          </ErrorBoundary>
        );
      case 'user-guide':
        return <UserGuideView company={activeCompany} employees={employees} />;
      case 'settings':
        return (
          <ErrorBoundary componentName="SettingsView">
            <SettingsView />
          </ErrorBoundary>
        );
      default:
        return null;
    }
  }

  return (
    <AppLayout
      employees={employees}
      onHireClick={() => setHireOpen(true)}
      onCommandClick={() => setPaletteOpen(true)}
    >
      {/* Keyed by destination so a view that failed to load is retried on
          the next visit instead of pinning the boundary's error state. */}
      <ErrorBoundary key={viewKey} componentName="ViewLoader">
        <Suspense fallback={viewLoading}>{renderContent()}</Suspense>
      </ErrorBoundary>
      <ChatDrawer employees={employees} />
      <HireDialog open={hireOpen} onOpenChange={setHireOpen} companyId={companyId} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} companyId={companyId} />
      <CopilotSidebar />
    </AppLayout>
  );
}
