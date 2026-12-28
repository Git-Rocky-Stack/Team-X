import type { Employee } from '@team-x/shared-types';

import { countIdle, countThinking } from './live-state-counts.js';

import { Lamp, Plate, ViewHeader, ViewState } from '@/components/console/index.js';
import { employeeStatus, groupByLevel } from '@/lib/employee-labels.js';
import { plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

function FloorCell({ employee }: { employee: Employee }) {
  const setSelected = useAppStore((s) => s.setSelectedEmployee);
  const liveState = useAppStore((s) => s.employeeLive[employee.id]);
  const { word, lamp } = employeeStatus(liveState?.status ?? employee.status);

  return (
    <button
      type="button"
      onClick={() => setSelected(employee.id)}
      aria-label={`${employee.name}, ${employee.title}, ${word}`}
      className="pad block px-3 py-2 text-left"
    >
      <span className="flex items-center justify-between gap-3">
        <span className="truncate text-body-strong text-foreground">{employee.name}</span>
        <Lamp label={lamp.label} tone={lamp.tone} className="shrink-0" />
      </span>
      <span className="block truncate text-caption text-muted-foreground">{employee.title}</span>
    </button>
  );
}

/** Everyone at their desk, by seniority. Select a desk to open its chat. */
export function FloorView({ employees }: { employees: Employee[] }) {
  const employeeLive = useAppStore((s) => s.employeeLive);
  // Counts come from this workspace's roster. The live map also holds other
  // workspaces, and counting it directly once drove the idle total negative.
  const thinking = countThinking(employees, employeeLive);

  return (
    <div className="rack">
      <ViewHeader
        title="Floor"
        description={
          thinking > 0
            ? `${plural(thinking, 'employee')} working, ${countIdle(employees, employeeLive)} idle.`
            : 'Everyone is idle.'
        }
      />
      {employees.length === 0 ? (
        <ViewState
          state="empty"
          title="No employees yet"
          description="Hire someone and their desk appears here."
        />
      ) : (
        groupByLevel(employees).map(({ label, members }) => (
          <Plate
            key={label}
            title={label}
            note={String(members.length)}
            bodyClassName="grid grid-cols-[repeat(auto-fill,minmax(224px,1fr))] content-start gap-2"
          >
            {members.map((employee) => (
              <FloorCell key={employee.id} employee={employee} />
            ))}
          </Plate>
        ))
      )}
    </div>
  );
}
