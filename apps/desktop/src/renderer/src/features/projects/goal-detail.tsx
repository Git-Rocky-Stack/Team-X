import type { Employee } from '@team-x/shared-types';

import {
  DetailBody,
  DetailFacts,
  DetailHeader,
  DetailSection,
  Lamp,
  Meter,
  SubviewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { RichText } from '@/components/ui/rich-text.js';
import { useDeleteGoal, useGoalDetail, useUpdateGoal } from '@/hooks/use-goals.js';
import { formatDate } from '@/lib/format.js';
import { GOAL_STATUSES, PROJECT_STATUSES, workLabel } from '@/lib/work-labels.js';
import { useAppStore } from '@/store/app-store.js';

interface GoalDetailPanelProps {
  goalId: string;
  employees: Employee[];
}

export function GoalDetailPanel({ goalId, employees }: GoalDetailPanelProps) {
  const setActiveGoalId = useAppStore((s) => s.setActiveGoalId);
  const setProjectsSubview = useAppStore((s) => s.setProjectsSubview);
  const setActiveProjectId = useAppStore((s) => s.setActiveProjectId);
  const { data: goal, isError, refetch } = useGoalDetail(goalId);
  const updateGoal = useUpdateGoal();
  const deleteGoal = useDeleteGoal();
  const close = () => setActiveGoalId(null);

  if (!goal) {
    return (
      <>
        <DetailHeader title="Goal" onClose={close} />
        {isError ? (
          <SubviewState
            state="error"
            title="This goal could not be loaded"
            action={
              <Button size="xs" variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        ) : (
          <SubviewState state="loading" title="Loading goal" />
        )}
      </>
    );
  }

  const status = workLabel(GOAL_STATUSES, goal.status);

  return (
    <div className="flex h-full flex-col">
      <DetailHeader
        title={goal.title}
        onClose={close}
        meta={<Lamp label={status.label} tone={status.tone} />}
        actions={
          <ConfirmButton
            label="Delete"
            confirmLabel="Delete goal"
            pendingLabel="Deleting…"
            pending={deleteGoal.isPending}
            onConfirm={() => deleteGoal.mutate(goal.id, { onSuccess: close })}
          />
        }
      />
      <DetailBody>
        <FormError error={deleteGoal.error} />
        {goal.description ? <RichText className="text-body">{goal.description}</RichText> : null}

        <Field label="Status" htmlFor="goal-detail-status">
          <NativeSelect
            id="goal-detail-status"
            value={goal.status}
            disabled={updateGoal.isPending}
            onChange={(event) => updateGoal.mutate({ goalId: goal.id, status: event.target.value })}
          >
            {GOAL_STATUSES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
          <FormError error={updateGoal.error} />
        </Field>

        <DetailFacts
          facts={[
            {
              label: 'Target date',
              value: goal.targetDate ? formatDate(goal.targetDate) : 'Not set',
            },
            { label: 'Created', value: formatDate(goal.createdAt) },
          ]}
        />

        <DetailSection title="Projects">
          {goal.projects.length === 0 ? (
            <p className="text-caption text-muted-foreground">
              No projects yet. Edit a project to point it at this goal.
            </p>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <Meter
                  className="flex-1"
                  variant="progress"
                  label="Goal progress"
                  value={goal.progressPct / 100}
                />
                <span className="text-caption text-muted-foreground">
                  {goal.progressPct}% complete
                </span>
              </div>
              <div className="glass divide-y divide-hairline">
                {goal.projects.map((project) => {
                  const projectStatus = workLabel(PROJECT_STATUSES, project.status);
                  const lead = employees.find((employee) => employee.id === project.leadId);
                  return (
                    <button
                      key={project.id}
                      type="button"
                      className="display-row"
                      onClick={() => {
                        close();
                        setProjectsSubview('kanban');
                        setActiveProjectId(project.id);
                      }}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body-sm">{project.title}</span>
                        <span className="block truncate text-caption text-muted-foreground">
                          {lead?.name ?? 'No lead'}
                        </span>
                      </span>
                      <Lamp label={projectStatus.label} tone={projectStatus.tone} />
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </DetailSection>
      </DetailBody>
    </div>
  );
}
