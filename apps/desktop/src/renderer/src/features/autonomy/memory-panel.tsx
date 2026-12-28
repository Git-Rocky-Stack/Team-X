import { useQueryClient } from '@tanstack/react-query';
import { MEMORY_SETTINGS_CLAMPS, MEMORY_TARGET_TOKEN_BUDGET_OPTIONS } from '@team-x/shared-types';
import { useMemo } from 'react';

import {
  groupThreads,
  isAgentThread,
  isCopilotThread,
  threadDisplayName,
} from '../chat/thread-list.js';

import { LoadError } from './load-error.js';
import { MemoryCheckpoints } from './memory-checkpoints.js';
import { MemoryContext } from './memory-context.js';
import { MemoryDigest } from './memory-digest.js';

import { Plate, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { useThreadList } from '@/hooks/use-chat.js';
import { useEmployees } from '@/hooks/use-employees.js';
import { useMemorySettings } from '@/hooks/use-settings.js';
import { useAppStore } from '@/store/app-store.js';

export function MemoryPanel({ companyId }: { companyId: string }) {
  const queryClient = useQueryClient();
  const threads = useThreadList(companyId);
  const { data: employees = [] } = useEmployees(companyId);
  const { data: settings } = useMemorySettings();
  const selectedId = useAppStore((state) => state.autonomyMemoryThreadId);
  const setSelectedId = useAppStore((state) => state.setAutonomyMemoryThreadId);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const openThread = useAppStore((state) => state.openThread);
  const groups = useMemo(() => groupThreads(threads.data ?? []), [threads.data]);

  if (threads.isLoading) return <ViewState state="loading" title="Loading threads" />;
  if (!threads.data) {
    return (
      <LoadError
        title="Threads could not be loaded"
        error={threads.error}
        onRetry={() => void threads.refetch()}
      />
    );
  }

  // The stored choice can belong to another workspace or a deleted thread.
  const thread =
    threads.data.find((entry) => entry.id === selectedId) ?? groups[0]?.threads[0] ?? null;
  if (!thread) {
    return (
      <ViewState
        state="empty"
        title="Nothing to remember yet"
        description="Send a message or run a routine, and what the thread keeps appears here."
      />
    );
  }

  return (
    <div className="rack" data-memory-panel="">
      <Plate bodyClassName="flex flex-wrap items-end gap-3">
        <Field label="Thread" htmlFor="memory-thread" className="min-w-64 flex-1">
          <NativeSelect
            id="memory-thread"
            value={thread.id}
            onChange={(event) => setSelectedId(event.target.value)}
            data-memory-thread-select=""
          >
            {groups.map((group) => (
              <optgroup key={group.title} label={group.title}>
                {group.threads.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {threadDisplayName(entry, employees)}
                  </option>
                ))}
              </optgroup>
            ))}
          </NativeSelect>
        </Field>
        <Button
          variant="outline"
          onClick={() => void queryClient.invalidateQueries({ queryKey: ['memory'] })}
        >
          Refresh
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setActiveView('chat');
            openThread({
              threadId: thread.id,
              isAgentThread: isAgentThread(thread),
              isCopilotThread: isCopilotThread(thread),
              employeeId:
                thread.members.find((member) => member.memberKind === 'employee')?.memberId ?? null,
            });
          }}
        >
          Open Chat
        </Button>
      </Plate>

      <div className="rack-row xl:grid-cols-2">
        <MemoryDigest companyId={companyId} threadId={thread.id} />
        <MemoryCheckpoints
          companyId={companyId}
          threadId={thread.id}
          limit={
            settings?.checkpointHistoryLimit ??
            MEMORY_SETTINGS_CLAMPS.checkpointHistoryLimit.default
          }
        />
      </div>

      <MemoryContext
        key={thread.id}
        companyId={companyId}
        threadId={thread.id}
        defaultBudget={settings?.defaultTargetTokenBudget ?? MEMORY_TARGET_TOKEN_BUDGET_OPTIONS[1]}
        recentTurnLimit={
          settings?.recentTurnLimit ?? MEMORY_SETTINGS_CLAMPS.recentTurnLimit.default
        }
      />
    </div>
  );
}
