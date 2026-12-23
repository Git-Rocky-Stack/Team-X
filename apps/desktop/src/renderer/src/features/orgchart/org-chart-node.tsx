import type { Employee } from '@team-x/shared-types';
import { useState } from 'react';

import { Button } from '@/components/ui/button.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { plural } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';

const DRAG_TYPE = 'application/x-teamx-employee-id';
const NO_MANAGER = '__root__';

interface OrgChartNodeProps {
  employee: Employee;
  childCount: number;
  managerId: string | null;
  managerOptions: Employee[];
  onChat: (employeeId: string) => void;
  onProfile: (employee: Employee) => void;
  onPromote: (employee: Employee) => void;
  onFire: (employee: Employee) => void;
  onSetManager: (employeeId: string, managerId: string | null) => void;
  children?: React.ReactNode;
}

/** One person and everyone who reports to them. Drop a row on another to move it there. */
export function OrgChartNode({
  employee,
  childCount,
  managerId,
  managerOptions,
  onChat,
  onProfile,
  onPromote,
  onFire,
  onSetManager,
  children,
}: OrgChartNodeProps) {
  const [actionsOpen, setActionsOpen] = useState(false);

  function handleDragStart(event: React.DragEvent<HTMLLIElement>) {
    event.stopPropagation();
    event.dataTransfer.setData(DRAG_TYPE, employee.id);
    event.dataTransfer.effectAllowed = 'move';
  }

  function handleDragOver(event: React.DragEvent<HTMLLIElement>) {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
  }

  function handleDrop(event: React.DragEvent<HTMLLIElement>) {
    event.preventDefault();
    event.stopPropagation();
    const draggedEmployeeId = event.dataTransfer.getData(DRAG_TYPE);
    if (draggedEmployeeId.length === 0 || draggedEmployeeId === employee.id) return;
    onSetManager(draggedEmployeeId, employee.id);
  }

  return (
    <li
      data-org-chart-node={employee.id}
      draggable
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <div
        className="group flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 rounded-inset px-3 py-1 hover:bg-foreground/5"
        data-org-chart-drag-handle={employee.id}
      >
        <button
          type="button"
          aria-expanded={actionsOpen}
          onClick={() => setActionsOpen((open) => !open)}
          className="flex min-w-0 flex-1 items-baseline justify-between gap-3 rounded-inset text-left"
        >
          <span className="min-w-0">
            <span className="block truncate text-body-sm">{employee.name}</span>
            <span className="block truncate text-caption text-muted-foreground">
              {employee.title}
            </span>
          </span>
          {childCount > 0 ? (
            <span className="shrink-0 text-caption text-muted-foreground">
              {plural(childCount, 'report')}
            </span>
          ) : null}
        </button>

        <div
          className={cn(
            // A narrow row has no room beside the name, so there they wait for a press.
            'hidden shrink-0 basis-full items-center gap-1 xl:basis-auto xl:group-focus-within:flex xl:group-hover:flex',
            actionsOpen && 'flex',
          )}
          data-org-chart-actions={employee.id}
        >
          <Button variant="ghost" size="xs" onClick={() => onChat(employee.id)}>
            Chat
          </Button>
          <Button
            variant="ghost"
            size="xs"
            data-org-chart-profile=""
            onClick={() => onProfile(employee)}
          >
            Details
          </Button>
          <Button
            variant="ghost"
            size="xs"
            data-org-chart-promote=""
            onClick={() => onPromote(employee)}
          >
            Promote
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="text-fault hover:text-fault"
            data-org-chart-fire=""
            onClick={() => onFire(employee)}
          >
            Fire
          </Button>
          <NativeSelect
            aria-label={`Reassign manager for ${employee.name}`}
            className="w-52"
            data-org-chart-manager-select=""
            value={managerId ?? NO_MANAGER}
            onChange={(event) =>
              onSetManager(
                employee.id,
                event.target.value === NO_MANAGER ? null : event.target.value,
              )
            }
          >
            <option value={NO_MANAGER}>Reports to nobody</option>
            {managerOptions
              .filter((manager) => manager.id !== employee.id)
              .map((manager) => (
                <option key={manager.id} value={manager.id}>
                  Reports to {manager.name}
                </option>
              ))}
          </NativeSelect>
        </div>
      </div>
      {childCount > 0 ? (
        <ul className="ml-4 border-l border-hairline-strong pl-2">{children}</ul>
      ) : null}
    </li>
  );
}
