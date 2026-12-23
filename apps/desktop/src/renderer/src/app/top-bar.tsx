import { BoardMessageQueue } from './board-message-queue.js';

import { FinishToggle, LatchPad, Notice, Screws } from '@/components/console';
import { WorkspaceSwitcher } from '@/features/workspace/workspace-switcher.js';
import { useFinish } from '@/hooks/use-finish.js';
import { useGoals } from '@/hooks/use-goals.js';
import { useUsageToday } from '@/hooks/use-usage-today.js';
import { formatSpend } from '@/lib/cost.js';
import { errorMessage } from '@/lib/errors.js';
import { cn } from '@/lib/utils.js';
import { useAppStore } from '@/store/app-store.js';

/** The goal the company is working toward, and the way to it. Too narrow to read, it is left out. */
function ObjectiveReadout() {
  const companyId = useAppStore((s) => s.companyId);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setProjectsSubview = useAppStore((s) => s.setProjectsSubview);
  const { data: goals = [] } = useGoals(companyId);
  const objective = goals.find((goal) => goal.status === 'active');

  return (
    <button
      type="button"
      onClick={() => {
        setProjectsSubview('goals');
        setActiveView('projects');
      }}
      title={objective?.title}
      className="glass hidden h-10 min-w-0 flex-1 items-center gap-3 px-3 text-left xl:flex"
    >
      <span className="shrink-0 text-silk text-muted-foreground">Goal</span>
      <span className={cn('truncate text-body-sm', objective ? 'glow' : 'text-muted-foreground')}>
        {objective?.title ?? 'No active goal'}
      </span>
    </button>
  );
}

function SpendReadout() {
  const companyId = useAppStore((s) => s.companyId);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const { data: usage } = useUsageToday(companyId);

  return (
    <button
      type="button"
      onClick={() => setActiveView('telemetry')}
      className="glass flex h-10 shrink-0 items-center gap-3 px-3"
    >
      <span className="text-silk text-muted-foreground">Today</span>
      <span className="glow text-body-sm tabular-nums">
        {formatSpend(usage?.costUsd ?? 0, usage?.unpricedRuns ?? 0)}
      </span>
    </button>
  );
}

/** Command plate: which company, what for, at what cost, and the global controls. */
export function TopBar({ onCommandClick }: { onCommandClick: () => void }) {
  const copilotOpen = useAppStore((s) => s.copilotSidebarOpen);
  const setCopilotOpen = useAppStore((s) => s.setCopilotSidebarOpen);
  const { finish, setFinish, error, clearError } = useFinish();

  return (
    <header className="plate z-20 flex h-16 shrink-0 items-center gap-3 px-8" data-top-bar-shell="">
      <Screws />
      <div className="shrink-0 pr-2">
        <span className="block text-engrave">Team-X</span>
        <span className="block text-caption text-muted-foreground" data-testid="app-brand-name">
          Strategia-X
        </span>
      </div>

      <WorkspaceSwitcher />
      <ObjectiveReadout />
      <SpendReadout />

      <div className="ml-auto flex shrink-0 items-center gap-1">
        <LatchPad on={false} onClick={onCommandClick} title="Command palette (Ctrl K)">
          Command
        </LatchPad>
        <LatchPad
          on={copilotOpen}
          onClick={() => setCopilotOpen(!copilotOpen)}
          aria-label="Copilot"
          aria-pressed={copilotOpen}
          title="Copilot (Ctrl Shift K)"
          data-copilot-toolbar-toggle=""
        >
          Copilot
        </LatchPad>
        <BoardMessageQueue />
        <FinishToggle finish={finish} onChange={setFinish} />
      </div>
      {error ? (
        <Notice
          failed
          message={`The finish was not saved. ${errorMessage(error)}`}
          onDismiss={clearError}
        />
      ) : null}
    </header>
  );
}
