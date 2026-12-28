import type { Employee } from '@team-x/shared-types';

import { Lamp, Plate, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

/** Characters of the live reply kept on screen; the full text is in the chat. */
const STREAM_TAIL = 1200;

function StreamPane({ employee, text }: { employee: Employee; text: string }) {
  const setSelected = useAppStore((s) => s.setSelectedEmployee);
  return (
    <Plate
      title={employee.name}
      note={employee.title}
      action={
        <>
          <Lamp label="Working" tone="live" />
          <Button variant="ghost" size="xs" onClick={() => setSelected(employee.id)}>
            Chat
          </Button>
        </>
      }
    >
      {/* Column-reverse keeps the newest line in view while the reply grows. */}
      <div className="glass flex h-64 flex-col-reverse overflow-y-auto px-4 py-3">
        {text.length > 0 ? (
          <pre className="whitespace-pre-wrap text-code-sm">{text.slice(-STREAM_TAIL)}</pre>
        ) : (
          <p className="mb-auto text-caption text-muted-foreground">Thinking…</p>
        )}
      </div>
    </Plate>
  );
}

/** What working employees are writing right now. Idle employees are on the Floor. */
export function StreamView({ employees }: { employees: Employee[] }) {
  const employeeLive = useAppStore((s) => s.employeeLive);
  // Filter the roster, not the live map: the map also holds other workspaces.
  const working = employees.filter((e) => employeeLive[e.id]?.status === 'thinking');

  return (
    <div className="rack">
      <ViewHeader
        title="Stream"
        description={
          working.length > 0
            ? `${plural(working.length, 'employee')} of ${employees.length} writing now.`
            : 'Live output from every working employee, side by side.'
        }
      />
      {working.length === 0 ? (
        <ViewState
          state="empty"
          title={employees.length === 0 ? 'No employees yet' : 'Nobody is working right now'}
          description={
            employees.length === 0
              ? 'Hire someone and their live output appears here.'
              : 'Assign a ticket or send a message, and the reply streams here as it is written.'
          }
        />
      ) : (
        <div className="rack-row xl:grid-cols-2">
          {working.map((employee) => (
            <StreamPane
              key={employee.id}
              employee={employee}
              text={employeeLive[employee.id]?.currentStream ?? ''}
            />
          ))}
        </div>
      )}
    </div>
  );
}
