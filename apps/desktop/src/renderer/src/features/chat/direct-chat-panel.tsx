import type { Employee } from '@team-x/shared-types';

import { Composer } from './composer.js';
import { ThreadHeader } from './thread-header.js';
import { ThreadMessages } from './thread-messages.js';
import { TurnFailureNotice } from './turn-failure-notice.js';
import { useDirectChat } from './use-direct-chat.js';

import { DetailBody, Lamp, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { employeeStatus } from '@/lib/employee-labels.js';
import { errorMessage } from '@/lib/errors.js';
import { useAppStore } from '@/store/app-store.js';

interface DirectChatPanelProps {
  employee: Employee;
  employees: Employee[];
}

/** The user's own thread with one employee. Mount it once per employee. */
export function DirectChatPanel({ employee, employees }: DirectChatPanelProps) {
  const chat = useDirectChat(employee.id);
  const status = useAppStore((s) => s.employeeLive[employee.id]?.status) ?? employee.status;
  const { lamp } = employeeStatus(status);

  return (
    <>
      <ThreadHeader
        title={employee.name}
        meta={
          <>
            <Lamp label={lamp.label} tone={lamp.tone} />
            <span>{employee.title}</span>
          </>
        }
        threadId={chat.threadId}
      />
      {chat.threadId === null && chat.openError ? (
        <DetailBody>
          <SubviewState
            state="error"
            title="The conversation could not be opened"
            description={errorMessage(chat.openError)}
            action={
              <Button size="xs" variant="outline" onClick={chat.reopen}>
                Retry
              </Button>
            }
          />
        </DetailBody>
      ) : (
        <ThreadMessages threadId={chat.threadId} employees={employees} directWith={employee.name} />
      )}
      {chat.failure ? (
        <div className="shrink-0 px-8 pb-4">
          <TurnFailureNotice employeeName={employee.name} error={chat.failure} />
        </div>
      ) : null}
      <Composer recipient={employee.name} chat={chat} />
    </>
  );
}
