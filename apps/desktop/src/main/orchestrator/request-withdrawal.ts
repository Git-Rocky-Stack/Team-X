/** What a request leaves in its conversation when its turn ends without an answer. */

import type { BuildOrchestratorOptions } from './contracts.js';
import { describeCallOff } from './held-turns.js';
import type { TurnTask } from './run-turn.js';
import { messageAbove } from './turn-context.js';

export interface RequestWithdrawalDeps
  extends Pick<BuildOrchestratorOptions, 'messagesRepo' | 'threadsRepo' | 'runCheckpointService'> {
  /** Whether a turn of somebody else still has to answer the same message. */
  isAskedOfOthers(task: TurnTask): boolean;
}

export interface RequestWithdrawal {
  /**
   * Keeps the request from every later turn. False when it stands although its turn was
   * stopped: a ticket is still theirs to do, and what is said in a meeting stays said.
   */
  withdraw(task: TurnTask): boolean;
  /** Withdraws it, and shows the person that nobody answers. */
  closeUnanswered(task: TurnTask): void;
  /** Withdraws it with a note for the person, who did not stop it here. Returns the note's id. */
  callOff(task: TurnTask, employeeName: string): string;
}

export function createRequestWithdrawal(deps: RequestWithdrawalDeps): RequestWithdrawal {
  const { messagesRepo, threadsRepo, runCheckpointService, isAskedOfOthers } = deps;

  /** Whether an employee has said something below it. To them it was a request, and stays one. */
  function wasAnswered({ threadId, messageId }: TurnTask): boolean {
    const rows = messagesRepo.listByThread(threadId);
    const below = rows.slice(rows.findIndex(({ id }) => id === messageId) + 1);
    return below.some(
      ({ authorKind, content }) => authorKind === 'employee' && content.trim().length > 0,
    );
  }

  function withdraw(task: TurnTask): boolean {
    const { threadId, employeeId, messageId, meetingPrompt, source } = task;
    if (meetingPrompt !== undefined) return false;
    if (source && source.kind !== 'schedule' && source.kind !== 'work-scan') return false;

    const thread = threadsRepo.getById(threadId);
    if (!thread || !messagesRepo.getById(messageId)) return true;
    // What the schedule asks of somebody is kept from the others for as long as it waits,
    // so nothing they have said since is an answer to it.
    const isForAll =
      thread.kind === 'dm' ||
      source?.kind === 'schedule' ||
      (!isAskedOfOthers(task) && !wasAnswered(task));
    messagesRepo.withdraw(messageId, isForAll ? null : employeeId);
    // One that waited for an approval left word of that.
    runCheckpointService?.dropApprovalCheckpoints({ employeeId, messageId });
    return true;
  }

  function leave(task: TurnTask, by: { id: string; kind: 'employee' | 'system' }, content: string) {
    return messagesRepo.append({
      threadId: task.threadId,
      authorId: by.id,
      authorKind: by.kind,
      content,
      parentId: messageAbove(threadsRepo.getById(task.threadId), task),
    });
  }

  return {
    withdraw,

    closeUnanswered(task) {
      if (task.meetingPrompt !== undefined) return;
      // What a stopped run leaves, for a turn that never had one.
      leave(task, { id: task.employeeId, kind: 'employee' }, '');
      withdraw(task);
    },

    callOff(task, employeeName) {
      const by = { id: 'system', kind: 'system' } as const;
      const noteId = leave(task, by, describeCallOff(employeeName));
      withdraw(task);
      // The note is about nothing that a later turn reads.
      messagesRepo.withdraw(noteId, null);
      return noteId;
    },
  };
}
