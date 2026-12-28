import type { Goal } from '@team-x/shared-types';

import { Lamp, Meter } from '@/components/console/index.js';
import { formatDate, plural } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';
import { GOAL_STATUSES, workLabel } from '@/lib/work-labels.js';

interface GoalRowProps {
  goal: Goal;
  projectCount: number;
  onClick: () => void;
}

export function GoalRow({ goal, projectCount, onClick }: GoalRowProps) {
  const status = workLabel(GOAL_STATUSES, goal.status);
  const running = goal.status === 'active';
  const overdue = running && goal.targetDate !== null && goal.targetDate < Date.now();

  return (
    <button type="button" onClick={onClick} className="display-row py-3">
      <span className="min-w-0 flex-1">
        <span className="block text-body-strong">{goal.title}</span>
        <span className="block text-caption text-muted-foreground">
          {plural(projectCount, 'project')}
          {goal.targetDate ? (
            <span className={cn(overdue && 'text-fault')}>
              , {overdue ? 'was due' : 'due'} {formatDate(goal.targetDate)}
            </span>
          ) : null}
        </span>
      </span>
      {running ? null : <Lamp label={status.label} tone={status.tone} />}
      <Meter
        className="w-36 shrink-0 xl:w-52"
        variant="progress"
        label="Goal progress"
        value={goal.progressPct / 100}
      />
      <span className="w-12 shrink-0 text-right font-mono tabular-nums">{goal.progressPct}%</span>
    </button>
  );
}
