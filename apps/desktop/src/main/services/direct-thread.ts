import { HUMAN_USER_ID } from '../db/human-user.js';
import type { GetOrCreateDmThreadInput, ThreadRow } from '../db/repos/threads.js';
import type { IpcEventBus } from '../ipc/handlers/deps-services.js';

export interface DirectThreadDeps {
  threadsRepo: {
    listByCompanyWithMembers(companyId: string): Pick<ThreadRow, 'id'>[];
    getOrCreateDmThread(input: GetOrCreateDmThreadInput): string;
  };
  bus?: Pick<IpcEventBus, 'emit'>;
}

/** The conversation between the person and one employee, opened when there is none yet. */
export function openDirectThread(
  { threadsRepo, bus }: DirectThreadDeps,
  { companyId, employeeId }: { companyId: string; employeeId: string },
): string {
  const earlier = threadsRepo.listByCompanyWithMembers(companyId);
  const threadId = threadsRepo.getOrCreateDmThread({
    companyId,
    employeeId,
    userId: HUMAN_USER_ID,
  });
  if (!earlier.some(({ id }) => id === threadId)) {
    bus?.emit({
      type: 'thread.created',
      companyId,
      actorId: HUMAN_USER_ID,
      actorKind: 'user',
      payload: { threadId, employeeId },
    });
  }
  return threadId;
}
