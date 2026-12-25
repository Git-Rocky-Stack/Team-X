import type { Employee, Goal, ProjectDetail, ProjectStatus, Ticket } from '@team-x/shared-types';
import { type FormEvent, useState } from 'react';

import { type ProjectDraft, ProjectFields, projectDraft, projectFields } from './project-form.js';

import {
  DetailBody,
  DetailFacts,
  DetailHeader,
  DetailSection,
  Lamp,
  LinkList,
  LinkPicker,
  LinkRow,
  Meter,
  SubviewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { RichText } from '@/components/ui/rich-text.js';
import {
  useDeleteProject,
  useLinkTicket,
  useProjectDetail,
  useUnlinkTicket,
  useUpdateProject,
} from '@/hooks/use-projects.js';
import { formatDate } from '@/lib/format.js';
import { PRIORITIES, PROJECT_STATUSES, TICKET_STATUSES, workLabel } from '@/lib/work-labels.js';
import { useAppStore } from '@/store/app-store.js';

interface ProjectDetailPanelProps {
  projectId: string;
  employees: Employee[];
  goals: Goal[];
  tickets: Ticket[];
}

export function ProjectDetailPanel({
  projectId,
  employees,
  goals,
  tickets,
}: ProjectDetailPanelProps) {
  const setActiveProjectId = useAppStore((s) => s.setActiveProjectId);
  const { data: project, isError, refetch } = useProjectDetail(projectId);
  const deleteProject = useDeleteProject();
  const [draft, setDraft] = useState<ProjectDraft | null>(null);
  const close = () => setActiveProjectId(null);

  if (!project) {
    return (
      <>
        <DetailHeader title="Project" onClose={close} />
        {isError ? (
          <SubviewState
            state="error"
            title="This project could not be loaded"
            action={
              <Button size="xs" variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        ) : (
          <SubviewState state="loading" title="Loading project" />
        )}
      </>
    );
  }

  const status = workLabel(PROJECT_STATUSES, project.status);

  return (
    <div className="flex h-full flex-col">
      <DetailHeader
        title={project.title}
        onClose={close}
        meta={
          <>
            <Lamp label={status.label} tone={status.tone} />
            <span>{workLabel(PRIORITIES, project.priority).label} priority</span>
          </>
        }
        actions={
          draft ? null : (
            <>
              <Button size="xs" variant="outline" onClick={() => setDraft(projectDraft(project))}>
                Edit
              </Button>
              <ConfirmButton
                label="Delete"
                confirmLabel="Delete project"
                pendingLabel="Deleting…"
                pending={deleteProject.isPending}
                onConfirm={() => deleteProject.mutate(project.id, { onSuccess: close })}
              />
            </>
          )
        }
      />
      <DetailBody>
        <FormError error={deleteProject.error} />
        {draft ? (
          <ProjectEditForm
            projectId={project.id}
            draft={draft}
            onChange={setDraft}
            onDone={() => setDraft(null)}
            employees={employees}
            goals={goals}
          />
        ) : (
          <ProjectOverview project={project} goals={goals} tickets={tickets} />
        )}
      </DetailBody>
    </div>
  );
}

interface ProjectEditFormProps {
  projectId: string;
  draft: ProjectDraft;
  onChange: (draft: ProjectDraft) => void;
  onDone: () => void;
  employees: Employee[];
  goals: Goal[];
}

function ProjectEditForm({
  projectId,
  draft,
  onChange,
  onDone,
  employees,
  goals,
}: ProjectEditFormProps) {
  const updateProject = useUpdateProject();

  function handleSave(event: FormEvent) {
    event.preventDefault();
    updateProject.mutate({ projectId, ...projectFields(draft) }, { onSuccess: onDone });
  }

  return (
    <form onSubmit={handleSave} className="space-y-3">
      <ProjectFields
        idPrefix="project-edit"
        draft={draft}
        onChange={onChange}
        employees={employees}
        goals={goals}
      />
      <FormError error={updateProject.error} />
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={draft.title.trim().length === 0 || updateProject.isPending}
        >
          {updateProject.isPending ? 'Saving…' : 'Save Project'}
        </Button>
      </div>
    </form>
  );
}

interface ProjectOverviewProps {
  project: ProjectDetail;
  goals: Goal[];
  tickets: Ticket[];
}

function ProjectOverview({ project, goals, tickets }: ProjectOverviewProps) {
  const updateProject = useUpdateProject();
  const goal = goals.find((candidate) => candidate.id === project.goalId);

  return (
    <div className="space-y-6">
      {project.description ? (
        <RichText className="text-body">{project.description}</RichText>
      ) : null}

      <Field label="Status" htmlFor="project-detail-status">
        <NativeSelect
          id="project-detail-status"
          value={project.status}
          disabled={updateProject.isPending}
          onChange={(event) =>
            updateProject.mutate({
              projectId: project.id,
              status: event.target.value as ProjectStatus,
            })
          }
        >
          {PROJECT_STATUSES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
        <FormError error={updateProject.error} />
      </Field>

      <DetailFacts
        facts={[
          { label: 'Lead', value: project.lead?.name ?? 'No lead' },
          { label: 'Goal', value: goal?.title ?? 'No goal' },
          {
            label: 'Target date',
            value: project.targetDate ? formatDate(project.targetDate) : 'Not set',
          },
          { label: 'Created', value: formatDate(project.createdAt) },
        ]}
      />

      <ProjectTickets project={project} tickets={tickets} />
    </div>
  );
}

function ProjectTickets({ project, tickets }: { project: ProjectDetail; tickets: Ticket[] }) {
  const link = useLinkTicket();
  const unlink = useUnlinkTicket();
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setActiveTicketId = useAppStore((s) => s.setActiveTicketId);
  const linkedIds = new Set(project.ticketIds);
  const linked = tickets.filter((ticket) => linkedIds.has(ticket.id));
  const available = tickets.filter((ticket) => !linkedIds.has(ticket.id));
  const { done, total } = project.ticketCounts;

  return (
    <DetailSection title="Tickets">
      {total > 0 ? (
        <div className="flex items-center gap-3">
          <Meter
            className="flex-1"
            variant="progress"
            label="Finished tickets"
            value={done / total}
          />
          <span className="text-caption text-muted-foreground">
            {done} of {total} done
          </span>
        </div>
      ) : (
        <p className="text-caption text-muted-foreground">
          No tickets yet. Add some to track progress.
        </p>
      )}
      {linked.length > 0 ? (
        <LinkList>
          {linked.map((ticket) => {
            const status = workLabel(TICKET_STATUSES, ticket.status);
            return (
              <LinkRow
                key={ticket.id}
                primary={ticket.title}
                trailing={<Lamp label={status.label} tone={status.tone} />}
                onOpen={() => {
                  setActiveView('tickets');
                  setActiveTicketId(ticket.id);
                }}
                removeLabel={`Remove ${ticket.title} from project`}
                onRemove={() => unlink.mutate({ projectId: project.id, ticketId: ticket.id })}
                disabled={unlink.isPending}
              />
            );
          })}
        </LinkList>
      ) : null}
      <LinkPicker
        label="Add a ticket to this project"
        placeholder="Add a ticket"
        options={available.map((ticket) => ({ value: ticket.id, label: ticket.title }))}
        onPick={(ticketId) => link.mutate({ projectId: project.id, ticketId })}
        disabled={link.isPending}
      />
      <FormError error={link.error ?? unlink.error} />
    </DetailSection>
  );
}
