import type { Employee, EmployeeStatus } from '@team-x/shared-types';

import { Lamp, Meter, PlateTitle, Screws } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { countThinking } from '@/features/dashboard/live-state-counts.js';
import { useEmployeeStatus } from '@/hooks/use-employee-status.js';
import { employeeStatus } from '@/lib/employee-labels.js';
import { cn } from '@/lib/utils.js';
import { useAppStore } from '@/store/app-store.js';

function EmployeeRow({ employee, status }: { employee: Employee; status: EmployeeStatus }) {
  const selectedId = useAppStore((s) => s.selectedEmployeeId);
  const setSelected = useAppStore((s) => s.setSelectedEmployee);
  const { word, lamp, idle } = employeeStatus(status);
  const isSelected = selectedId === employee.id;

  // `{name}, {title}. {status}. Click to open|close chat.` gives screen readers
  // one announcement, and the E2E specs select rows by its `{name}, {title}` prefix.
  const ariaLabel = `${employee.name}, ${employee.title}. ${word}. Click to ${
    isSelected ? 'close' : 'open'
  } chat.`;

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={() => setSelected(isSelected ? null : employee.id)}
      className={cn('display-row', isSelected && 'display-row-active')}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-sm">{employee.name}</span>
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-caption text-muted-foreground">{employee.title}</span>
          {idle ? null : <Lamp label={lamp.label} tone={lamp.tone} />}
        </span>
      </span>
    </button>
  );
}

interface TeamRailProps {
  employees: Employee[];
  onHireClick: () => void;
}

/** Right rail: who is on the team, who is working, and the way into their chats. */
export function TeamRail({ employees, onHireClick }: TeamRailProps) {
  const employeeLive = useAppStore((s) => s.employeeLive);
  const statusOf = useEmployeeStatus();
  const openThreadList = useAppStore((s) => s.openThreadList);
  const working = countThinking(employees, employeeLive);

  return (
    <aside aria-label="Team" className="plate flex w-56 shrink-0 flex-col gap-4 px-2 py-4 xl:w-64">
      <Screws />
      <PlateTitle title="Team" className="px-6">
        <Button variant="outline" size="xs" onClick={onHireClick}>
          Hire
        </Button>
      </PlateTitle>

      {employees.length > 0 ? (
        <div className="space-y-2 px-6">
          <div className="flex items-baseline justify-between text-silk text-muted-foreground">
            <span>Working</span>
            <output className="tabular-nums" aria-live="polite">
              {working} of {employees.length}
            </output>
          </div>
          <Meter
            value={working / employees.length}
            segments={16}
            variant="progress"
            label="Share of the team working"
          />
        </div>
      ) : null}

      <div className="glass min-h-0 flex-1 divide-y divide-hairline overflow-y-auto">
        {employees.map((employee) => (
          <EmployeeRow key={employee.id} employee={employee} status={statusOf(employee)} />
        ))}
        {employees.length === 0 ? (
          <p className="p-4 text-body-sm text-muted-foreground">
            No employees yet. Hire the first one to start assigning work.
          </p>
        ) : null}
      </div>

      <div className="px-6">
        <Button variant="outline" size="sm" className="w-full" onClick={() => openThreadList()}>
          Threads
        </Button>
      </div>
    </aside>
  );
}
