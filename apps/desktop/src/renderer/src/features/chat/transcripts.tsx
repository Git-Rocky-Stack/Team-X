import type { Employee, Thread } from '@team-x/shared-types';
import type { ReactNode } from 'react';

import { ThreadHeader } from './thread-header.js';
import { threadDisplayName } from './thread-list.js';
import { ThreadMessages } from './thread-messages.js';

import { DetailFooter } from '@/components/console/index.js';
import { type AgentStreamResult, useAgentStepStream } from '@/hooks/use-agent-step-stream.js';
import { plural } from '@/lib/format.js';
import { runEndReason } from '@/lib/run-end-reason.js';
import { cn } from '@/lib/utils.js';

interface TranscriptProps {
  threadId: string;
  /** Undefined until the list of threads has it. */
  thread: Thread | undefined;
  employees: Employee[];
}

/** Replaces the composer in transcripts nobody can write to. */
function ReadOnlyNote({ children, fault = false }: { children: ReactNode; fault?: boolean }) {
  return (
    <DetailFooter>
      <p className={cn('text-caption', fault ? 'text-fault' : 'text-muted-foreground')}>
        {children}
      </p>
    </DetailFooter>
  );
}

/** One line on how a Copilot run is going. */
function copilotSummary(result: AgentStreamResult | null, steps: number): string {
  if (result?.kind === 'completed') {
    return `Finished in ${plural(result.payload.totalSteps, 'step')}.`;
  }
  if (result?.kind === 'failed') return `${runEndReason(result.payload.reason)}.`;
  if (steps > 0) return `Working, ${plural(steps, 'step')} so far.`;
  return 'A conversation with the Copilot.';
}

export function CopilotTranscript({ threadId, thread, employees }: TranscriptProps) {
  const { steps, result } = useAgentStepStream(threadId);
  return (
    <>
      <ThreadHeader
        title={thread?.subject ?? 'Copilot'}
        meta={copilotSummary(result, steps.length)}
        threadId={threadId}
      />
      <ThreadMessages threadId={threadId} employees={employees} />
      {result?.kind === 'failed' ? (
        <ReadOnlyNote fault>{result.payload.message}</ReadOnlyNote>
      ) : (
        <ReadOnlyNote>Copilot transcript is read only in the drawer.</ReadOnlyNote>
      )}
    </>
  );
}

export function AgentTranscript({ threadId, thread, employees }: TranscriptProps) {
  return (
    <>
      <ThreadHeader
        title={thread ? threadDisplayName(thread, employees) : 'Conversation'}
        meta="A conversation between employees."
        threadId={threadId}
      />
      <ThreadMessages threadId={threadId} employees={employees} />
      <ReadOnlyNote>You are observing. Employees write here, you cannot.</ReadOnlyNote>
    </>
  );
}

interface FormerEmployeeTranscriptProps {
  threadId: string;
  employee: Employee;
  employees: Employee[];
}

/** Your line with someone who was fired: what was said stays, and nobody is there to answer. */
export function FormerEmployeeTranscript({
  threadId,
  employee,
  employees,
}: FormerEmployeeTranscriptProps) {
  return (
    <>
      <ThreadHeader title={employee.name} meta={employee.title} threadId={threadId} />
      <ThreadMessages threadId={threadId} employees={employees} directWith={employee.name} />
      <ReadOnlyNote>{employee.name} was fired. You can read this, but not write here.</ReadOnlyNote>
    </>
  );
}
