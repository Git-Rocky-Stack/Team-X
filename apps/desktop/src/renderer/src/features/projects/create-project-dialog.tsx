import type { Employee, Goal } from '@team-x/shared-types';
import { useState } from 'react';

import { EMPTY_PROJECT, ProjectFields, projectFields } from './project-form.js';

import { FormDialog } from '@/components/ui/form-dialog.js';
import { useCreateProject } from '@/hooks/use-projects.js';

interface CreateProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
  employees: Employee[];
  goals: Goal[];
}

export function CreateProjectDialog({
  open,
  onOpenChange,
  companyId,
  employees,
  goals,
}: CreateProjectDialogProps) {
  const [draft, setDraft] = useState(EMPTY_PROJECT);
  const createProject = useCreateProject();

  function handleSubmit() {
    if (!companyId) return;
    createProject.mutate(
      { companyId, ...projectFields(draft) },
      {
        onSuccess: () => {
          setDraft(EMPTY_PROJECT);
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Create project"
      description="A project groups tickets and counts toward the goal it belongs to."
      submitLabel="Create Project"
      pendingLabel="Creating…"
      pending={createProject.isPending}
      canSubmit={companyId !== null && draft.title.trim().length > 0}
      onSubmit={handleSubmit}
      error={createProject.error}
    >
      <ProjectFields
        idPrefix="project"
        draft={draft}
        onChange={setDraft}
        employees={employees}
        goals={goals}
      />
    </FormDialog>
  );
}
