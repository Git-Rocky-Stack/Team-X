import type { Employee } from '@team-x/shared-types';
import { useState } from 'react';

import { CreateGoalDialog } from './create-goal-dialog.js';
import { GoalDetailPanel } from './goal-detail.js';
import { GoalRow } from './goal-row.js';

import { Plate, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useGoalEventSync, useGoals } from '@/hooks/use-goals.js';
import { useProjects } from '@/hooks/use-projects.js';
import { GOAL_STATUSES } from '@/lib/work-labels.js';
import { useAppStore } from '@/store/app-store.js';

interface GoalsViewProps {
  companyId: string | null;
  employees: Employee[];
}

export function GoalsView({ companyId, employees }: GoalsViewProps) {
  const { data: goals = [], isLoading, isError, refetch } = useGoals(companyId);
  const { data: projects = [] } = useProjects(companyId);
  useGoalEventSync(companyId);
  const activeGoalId = useAppStore((s) => s.activeGoalId);
  const setActiveGoalId = useAppStore((s) => s.setActiveGoalId);
  const [createOpen, setCreateOpen] = useState(false);

  function body() {
    if (isLoading) return <ViewState state="loading" title="Loading goals" />;
    if (isError) {
      return (
        <ViewState
          state="error"
          title="Goals could not be loaded"
          action={
            <Button size="xs" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          }
        />
      );
    }
    if (goals.length === 0) {
      return (
        <ViewState
          state="empty"
          title="No goals yet"
          description="Create one, then point projects at it to see how close it is."
        />
      );
    }
    return GOAL_STATUSES.map((status) => {
      const group = goals.filter((goal) => goal.status === status.value);
      if (group.length === 0) return null;
      return (
        <Plate key={status.value} title={status.label} note={String(group.length)}>
          <div className="glass divide-y divide-hairline">
            {group.map((goal) => (
              <GoalRow
                key={goal.id}
                goal={goal}
                projectCount={projects.filter((project) => project.goalId === goal.id).length}
                onClick={() => setActiveGoalId(goal.id)}
              />
            ))}
          </div>
        </Plate>
      );
    });
  }

  return (
    <div className="rack">
      <ViewHeader
        title="Goals"
        description="What the company is trying to achieve, measured by finished projects."
        actions={
          <Button size="xs" onClick={() => setCreateOpen(true)} disabled={!companyId}>
            Create Goal
          </Button>
        }
      />
      {body()}

      <DetailSheet
        open={activeGoalId !== null}
        onClose={() => setActiveGoalId(null)}
        label="Goal"
        description="Progress, status and projects for one goal."
      >
        {activeGoalId ? <GoalDetailPanel goalId={activeGoalId} employees={employees} /> : null}
      </DetailSheet>

      <CreateGoalDialog open={createOpen} onOpenChange={setCreateOpen} companyId={companyId} />
    </div>
  );
}
