import type { Employee, Goal, Project } from '@team-x/shared-types';

import { Field } from '@/components/ui/field.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { Textarea } from '@/components/ui/textarea.js';
import { fromDateInput, toDateInput } from '@/lib/date-input.js';
import { PRIORITIES } from '@/lib/work-labels.js';

export interface ProjectDraft {
  title: string;
  description: string;
  priority: string;
  leadId: string;
  goalId: string;
  targetDate: string;
}

export const EMPTY_PROJECT: ProjectDraft = {
  title: '',
  description: '',
  priority: 'medium',
  leadId: '',
  goalId: '',
  targetDate: '',
};

export function projectDraft(project: Project): ProjectDraft {
  return {
    title: project.title,
    description: project.description,
    priority: project.priority,
    leadId: project.leadId ?? '',
    goalId: project.goalId ?? '',
    targetDate: toDateInput(project.targetDate),
  };
}

/** What `projects.create` and `projects.update` both take. An empty choice is stored as none. */
export function projectFields(draft: ProjectDraft) {
  return {
    title: draft.title.trim(),
    description: draft.description.trim(),
    priority: draft.priority,
    leadId: draft.leadId || null,
    goalId: draft.goalId || null,
    targetDate: fromDateInput(draft.targetDate),
  };
}

interface ProjectFieldsProps {
  /** Keeps ids unique when the create dialog opens over an edit form. */
  idPrefix: 'project' | 'project-edit';
  draft: ProjectDraft;
  onChange: (draft: ProjectDraft) => void;
  employees: Employee[];
  goals: Goal[];
}

export function ProjectFields({ idPrefix, draft, onChange, employees, goals }: ProjectFieldsProps) {
  const patch = (change: Partial<ProjectDraft>) => onChange({ ...draft, ...change });
  return (
    <>
      <Field label="Title" htmlFor={`${idPrefix}-title`}>
        <Input
          id={`${idPrefix}-title`}
          value={draft.title}
          onChange={(event) => patch({ title: event.target.value })}
          placeholder="Project name"
        />
      </Field>
      <Field label="Description" htmlFor={`${idPrefix}-description`}>
        <Textarea
          id={`${idPrefix}-description`}
          value={draft.description}
          onChange={(event) => patch({ description: event.target.value })}
          placeholder="Scope, and what finished looks like"
          rows={4}
        />
      </Field>
      <Field label="Lead" htmlFor={`${idPrefix}-lead`}>
        <NativeSelect
          id={`${idPrefix}-lead`}
          value={draft.leadId}
          onChange={(event) => patch({ leadId: event.target.value })}
        >
          <option value="">No lead</option>
          {employees.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.name}, {employee.title}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Goal" htmlFor={`${idPrefix}-goal`}>
        <NativeSelect
          id={`${idPrefix}-goal`}
          value={draft.goalId}
          onChange={(event) => patch({ goalId: event.target.value })}
        >
          <option value="">No goal</option>
          {goals.map((goal) => (
            <option key={goal.id} value={goal.id}>
              {goal.title}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Priority" htmlFor={`${idPrefix}-priority`}>
          <NativeSelect
            id={`${idPrefix}-priority`}
            value={draft.priority}
            onChange={(event) => patch({ priority: event.target.value })}
          >
            {PRIORITIES.map((priority) => (
              <option key={priority.value} value={priority.value}>
                {priority.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Target date" htmlFor={`${idPrefix}-target-date`}>
          <Input
            id={`${idPrefix}-target-date`}
            type="date"
            value={draft.targetDate}
            onChange={(event) => patch({ targetDate: event.target.value })}
          />
        </Field>
      </div>
    </>
  );
}
