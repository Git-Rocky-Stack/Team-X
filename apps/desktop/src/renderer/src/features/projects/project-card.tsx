import type { Employee, Project } from '@team-x/shared-types';

import { Lamp } from '@/components/console/index.js';
import { formatDate } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';
import { PRIORITIES, isRaisedPriority, workLabel } from '@/lib/work-labels.js';

interface ProjectCardProps {
  project: Project;
  employees: Employee[];
  onClick: () => void;
}

export function ProjectCard({ project, employees, onClick }: ProjectCardProps) {
  const lead = employees.find((employee) => employee.id === project.leadId);
  const running = project.status === 'planning' || project.status === 'active';
  const overdue = running && project.targetDate !== null && project.targetDate < Date.now();
  const priority = workLabel(PRIORITIES, project.priority);

  return (
    <button type="button" onClick={onClick} className="pad w-full space-y-2 p-3 text-left">
      <span className="line-clamp-3 text-body-sm text-foreground">{project.title}</span>
      <span className="block text-caption text-muted-foreground">
        <span className="block truncate">{lead?.name ?? 'No lead'}</span>
        {project.targetDate ? (
          <span className={cn('block', overdue && 'text-fault')}>
            {overdue ? 'Overdue' : `Due ${formatDate(project.targetDate)}`}
          </span>
        ) : null}
      </span>
      {isRaisedPriority(project.priority) ? (
        <Lamp label={priority.label} tone={priority.tone} />
      ) : null}
    </button>
  );
}
