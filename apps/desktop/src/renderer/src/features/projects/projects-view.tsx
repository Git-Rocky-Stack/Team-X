import type { Employee, Goal, Project, Ticket } from '@team-x/shared-types';
import { useState } from 'react';

import { CreateProjectDialog } from './create-project-dialog.js';
import { GoalsView } from './goals-view.js';
import { ProjectCard } from './project-card.js';
import { ProjectDetailPanel } from './project-detail.js';
import { ProjectsSubtabs } from './projects-subtabs.js';
import { ScheduleView } from './schedule-view.js';

import { Board, Notice, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { useGoals } from '@/hooks/use-goals.js';
import { useProjects, useUpdateProject } from '@/hooks/use-projects.js';
import { useTickets } from '@/hooks/use-tickets.js';
import { errorMessage } from '@/lib/errors.js';
import { PROJECT_STATUSES } from '@/lib/work-labels.js';
import { useAppStore } from '@/store/app-store.js';

interface ProjectsViewProps {
  companyId: string | null;
  employees: Employee[];
}

export function ProjectsView({ companyId, employees }: ProjectsViewProps) {
  const { data: goals = [] } = useGoals(companyId);
  const { data: tickets = [] } = useTickets(companyId);
  const { data: projects = [] } = useProjects(companyId);
  const subview = useAppStore((s) => s.projectsSubview);

  return (
    <div className="rack">
      <ProjectsSubtabs />
      {subview === 'goals' ? (
        <GoalsView companyId={companyId} employees={employees} />
      ) : subview === 'schedule' ? (
        <ScheduleView
          companyId={companyId}
          employees={employees}
          tickets={tickets}
          projects={projects}
          goals={goals}
        />
      ) : (
        <ProjectBoard companyId={companyId} employees={employees} goals={goals} tickets={tickets} />
      )}
    </div>
  );
}

interface ProjectBoardProps extends ProjectsViewProps {
  goals: Goal[];
  tickets: Ticket[];
}

function ProjectBoard({ companyId, employees, goals, tickets }: ProjectBoardProps) {
  const { data: projects = [], isLoading, isError, refetch } = useProjects(companyId);
  const updateProject = useUpdateProject();
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const setActiveProjectId = useAppStore((s) => s.setActiveProjectId);
  const [createOpen, setCreateOpen] = useState(false);

  function body(items: Project[]) {
    if (isLoading) {
      return <ViewState state="loading" title="Loading projects" />;
    }
    if (isError) {
      return (
        <ViewState
          state="error"
          title="Projects could not be loaded"
          action={
            <Button size="xs" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          }
        />
      );
    }
    if (items.length === 0) {
      return (
        <ViewState
          state="empty"
          title="No projects yet"
          description="Create one to group tickets that finish together."
        />
      );
    }
    return (
      <Board
        columns={PROJECT_STATUSES}
        items={items}
        onMove={(project, status) => updateProject.mutate({ projectId: project.id, status })}
        renderCard={(project) => (
          <ProjectCard
            project={project}
            employees={employees}
            onClick={() => setActiveProjectId(project.id)}
          />
        )}
      />
    );
  }

  return (
    <div className="rack">
      <ViewHeader
        title="Projects"
        description="Drag a project to change its status."
        actions={
          <Button size="xs" onClick={() => setCreateOpen(true)} disabled={!companyId}>
            Create Project
          </Button>
        }
      />
      {body(projects)}
      {updateProject.error ? (
        <Notice
          failed
          message={`The project was not moved. ${errorMessage(updateProject.error)}`}
          onDismiss={updateProject.reset}
        />
      ) : null}

      <DetailSheet
        open={activeProjectId !== null}
        onClose={() => setActiveProjectId(null)}
        label="Project"
        description="Status, lead, goal and tickets for one project."
      >
        {activeProjectId ? (
          <ProjectDetailPanel
            key={activeProjectId}
            projectId={activeProjectId}
            employees={employees}
            goals={goals}
            tickets={tickets}
          />
        ) : null}
      </DetailSheet>

      <CreateProjectDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        companyId={companyId}
        employees={employees}
        goals={goals}
      />
    </div>
  );
}
