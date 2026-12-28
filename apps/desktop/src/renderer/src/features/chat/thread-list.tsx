import type { Employee, Thread } from '@team-x/shared-types';

import { useEveryEmployee } from '@/hooks/use-employees.js';
import { formatRelative } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';
import { type OpenThreadOpts, useAppStore } from '@/store/app-store.js';

/** True when every member in the thread is an employee (no human user). */
export function isAgentThread(thread: Thread): boolean {
  return thread.members.length > 0 && thread.members.every((m) => m.memberKind === 'employee');
}

/**
 * True for the user's threads with the Copilot. Reads the server-computed
 * `isSystemAgent` flag, which threads saved before it existed do not carry.
 */
export function isCopilotThread(thread: Thread): boolean {
  return thread.isSystemAgent === true;
}

/** The subject, or the employees in the thread. The user is in every one, so is not named. */
export function threadDisplayName(thread: Thread, employees: Employee[]): string {
  if (thread.subject) return thread.subject;
  const names = thread.members
    .filter((member) => member.memberKind === 'employee')
    .map((member) => employees.find((e) => e.id === member.memberId)?.name ?? 'Former employee');
  return names.length > 0 ? names.join(' and ') : 'Untitled thread';
}

/** How the drawer shows a thread: as a transcript, or as the user's line with its employee. */
export function openThreadOptions(thread: Thread): OpenThreadOpts {
  const copilot = isCopilotThread(thread);
  const readOnly = copilot || isAgentThread(thread);
  const employee = thread.members.find((member) => member.memberKind === 'employee');
  return {
    threadId: thread.id,
    isCopilotThread: copilot,
    isAgentThread: readOnly && !copilot,
    employeeId: readOnly ? null : (employee?.memberId ?? null),
  };
}

type SectionKey = 'direct' | 'copilot' | 'meeting' | 'ticket' | 'agent';

const SECTIONS: readonly { key: SectionKey; title: string }[] = [
  { key: 'direct', title: 'With you' },
  { key: 'copilot', title: 'Copilot' },
  { key: 'meeting', title: 'Meetings' },
  { key: 'ticket', title: 'Tickets' },
  { key: 'agent', title: 'Between employees' },
];

function sectionOf(thread: Thread): SectionKey {
  if (isCopilotThread(thread)) return 'copilot';
  if (thread.kind === 'ticket' || thread.kind === 'meeting') return thread.kind;
  return isAgentThread(thread) ? 'agent' : 'direct';
}

export interface ThreadGroup {
  title: string;
  threads: Thread[];
}

/** Every thread, grouped by who is talking. Groups with nothing in them are left out. */
export function groupThreads(threads: Thread[]): ThreadGroup[] {
  return SECTIONS.map(({ key, title }) => ({
    title,
    threads: threads.filter((thread) => sectionOf(thread) === key),
  })).filter((group) => group.threads.length > 0);
}

interface ThreadListProps {
  threads: Thread[];
  employees: Employee[];
  activeThreadId: string | null;
  onSelectThread: (threadId: string) => void;
}

/** One group's threads, newest first. The view and the drawer each give it a heading. */
export function ThreadList({
  threads,
  employees,
  activeThreadId,
  onSelectThread,
}: ThreadListProps) {
  const companyId = useAppStore((s) => s.companyId);
  const { data: everyone = employees } = useEveryEmployee(companyId);
  return (
    <div className="glass divide-y divide-hairline">
      {threads.map((thread) => {
        const active = thread.id === activeThreadId;
        return (
          <button
            key={thread.id}
            type="button"
            aria-current={active ? 'true' : undefined}
            onClick={() => onSelectThread(thread.id)}
            className={cn('display-row', active && 'display-row-active')}
          >
            <span className="min-w-0 flex-1 truncate text-body-sm">
              {threadDisplayName(thread, everyone)}
            </span>
            <span className="w-20 shrink-0 text-right text-caption text-muted-foreground">
              {formatRelative(thread.lastMessageAt, 'Empty')}
            </span>
          </button>
        );
      })}
    </div>
  );
}
