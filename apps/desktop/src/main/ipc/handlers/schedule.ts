/**
 * IPC handlers — Schedule items: list, create, update, delete, and the derived
 * ticket/project/goal timeline.
 * Split from handlers.ts by bounded context (audit 2026-10-07 P1-7).
 */
import type { ScheduleItemRow, UpdateScheduleItemInput } from '../../db/repos/schedule-items.js';

import { optionalText } from './arguments.js';
import type { HandlerContext } from './context.js';
import type { IpcHandlers } from './contract.js';
import { HUMAN_USER_ID } from './deps.js';
import {
  SCHEDULE_ITEM_KINDS,
  SCHEDULE_ITEM_STATUSES,
  WORK_PRIORITIES,
  assertCompanyActive,
  normalizeOptionalId,
  normalizeScheduleTimestamp,
  rowToScheduleItem,
  scheduleItemInRange,
} from './mappers.js';

export type ScheduleHandlers = Pick<
  IpcHandlers,
  'scheduleList' | 'scheduleCreate' | 'scheduleUpdate' | 'scheduleComplete' | 'scheduleDelete'
>;

export function createScheduleHandlers(ctx: HandlerContext): ScheduleHandlers {
  const {
    companiesRepo,
    scheduleItemsRepo,
    orchestrator,
    runInTransaction,
    emitUserAuditEvent,
    validateLinks,
    cancelScheduleWakeup,
    attachWakeupIfNeeded,
    hasWaitingWakeup,
    listWaitingScheduledWork,
    buildDerivedScheduleItems,
  } = ctx;

  /**
   * A wakeup that is still waiting carries the entry's old details, so any edit
   * replaces it. Once it has run, only a new time, assignee or status wakes
   * somebody again: correcting a title must not repeat the work. The turn it asked
   * for may still wait. That reads the entry when it starts, but in the conversation
   * of the ticket the entry was linked to.
   */
  function needsNewWakeup(current: ScheduleItemRow, patch: UpdateScheduleItemInput): boolean {
    if (hasWaitingWakeup(current.wakeupRequestId)) return true;
    const isMoved = patch.ticketId !== undefined && patch.ticketId !== current.ticketId;
    if (isMoved && listWaitingScheduledWork().some(({ itemId }) => itemId === current.id)) {
      return true;
    }
    return (['startsAt', 'assigneeId', 'status'] as const).some(
      (key) => patch[key] !== undefined && patch[key] !== current[key],
    );
  }

  /** Neither the wakeup to come nor the turn it has already asked for may start this. */
  function callOffScheduled({ id, wakeupRequestId }: ScheduleItemRow): void {
    orchestrator.callOff({ scheduleItemId: id });
    cancelScheduleWakeup(wakeupRequestId);
  }

  return {
    async scheduleList(req) {
      if (typeof req.companyId !== 'string' || req.companyId.length === 0) {
        throw new Error('[ipc] schedule.list: companyId is required');
      }
      assertCompanyActive(companiesRepo, req.companyId, 'schedule.list');
      const manualItems = scheduleItemsRepo.listByCompany(req.companyId).map(rowToScheduleItem);
      const derivedItems =
        req.includeDerived === false ? [] : buildDerivedScheduleItems(req.companyId);
      return [...manualItems, ...derivedItems]
        .filter((item) => scheduleItemInRange(item, req.from, req.to))
        .sort((a, b) => a.startsAt - b.startsAt || a.title.localeCompare(b.title));
    },

    async scheduleCreate(req) {
      if (typeof req.companyId !== 'string' || req.companyId.length === 0) {
        throw new Error('[ipc] schedule.create: companyId is required');
      }
      assertCompanyActive(companiesRepo, req.companyId, 'schedule.create');
      if (typeof req.title !== 'string' || req.title.trim().length === 0) {
        throw new Error('[ipc] schedule.create: title is required');
      }
      const title = req.title.trim();
      if (title.length > 160) {
        throw new Error('[ipc] schedule.create: title must be 160 characters or fewer');
      }
      const kind = req.kind ?? 'task';
      if (!SCHEDULE_ITEM_KINDS.includes(kind)) {
        throw new Error('[ipc] schedule.create: kind is invalid');
      }
      const priority = req.priority ?? 'medium';
      if (!WORK_PRIORITIES.includes(priority)) {
        throw new Error('[ipc] schedule.create: priority is invalid');
      }
      const startsAt = normalizeScheduleTimestamp(req.startsAt, 'startsAt', true);
      const endsAt = normalizeScheduleTimestamp(req.endsAt, 'endsAt', false);
      const reminderAt = normalizeScheduleTimestamp(req.reminderAt, 'reminderAt', false);
      if (startsAt === null) {
        throw new Error('[ipc] schedule.create: startsAt is required');
      }
      if (endsAt !== null && endsAt < startsAt) {
        throw new Error('[ipc] schedule.create: endsAt must be after startsAt');
      }

      const ticketId = normalizeOptionalId(req.ticketId, 'ticketId') ?? null;
      const projectId = normalizeOptionalId(req.projectId, 'projectId') ?? null;
      const goalId = normalizeOptionalId(req.goalId, 'goalId') ?? null;
      const assigneeId = normalizeOptionalId(req.assigneeId, 'assigneeId') ?? null;
      validateLinks(
        req.companyId,
        { ticketId, projectId, goalId, employeeId: assigneeId },
        'schedule.create',
      );

      const scheduleItemId = scheduleItemsRepo.create({
        companyId: req.companyId,
        title,
        description: req.description?.trim() ?? '',
        kind,
        priority,
        startsAt,
        endsAt,
        reminderAt,
        ticketId,
        projectId,
        goalId,
        assigneeId,
        createdById: HUMAN_USER_ID,
        createdByKind: 'user',
      });
      const wakeupRequestId = attachWakeupIfNeeded(scheduleItemId);

      emitUserAuditEvent('schedule.created', req.companyId, {
        scheduleItemId,
        title,
        startsAt,
        ticketId,
        projectId,
        goalId,
        assigneeId,
        wakeupRequestId,
        createdAt: Date.now(),
      });

      return { scheduleItemId, wakeupRequestId };
    },

    async scheduleUpdate(req) {
      if (typeof req.scheduleItemId !== 'string' || req.scheduleItemId.length === 0) {
        throw new Error('[ipc] schedule.update: scheduleItemId is required');
      }
      const current = scheduleItemsRepo.getById(req.scheduleItemId);
      if (!current) {
        throw new Error(`[ipc] schedule.update: schedule item not found: ${req.scheduleItemId}`);
      }
      assertCompanyActive(companiesRepo, current.companyId, 'schedule.update');
      const patch: UpdateScheduleItemInput = {};

      if (req.title !== undefined) {
        if (typeof req.title !== 'string' || req.title.trim().length === 0) {
          throw new Error('[ipc] schedule.update: title must be non-empty when provided');
        }
        const title = req.title.trim();
        if (title.length > 160) {
          throw new Error('[ipc] schedule.update: title must be 160 characters or fewer');
        }
        patch.title = title;
      }
      if (req.description !== undefined) {
        patch.description = optionalText(req.description, 'schedule.update', 'description')?.trim();
      }
      if (req.kind !== undefined) {
        if (!SCHEDULE_ITEM_KINDS.includes(req.kind)) {
          throw new Error('[ipc] schedule.update: kind is invalid');
        }
        patch.kind = req.kind;
      }
      if (req.status !== undefined) {
        if (!SCHEDULE_ITEM_STATUSES.includes(req.status)) {
          throw new Error('[ipc] schedule.update: status is invalid');
        }
        patch.status = req.status;
        patch.completedAt =
          req.status === 'completed' || req.status === 'cancelled' ? Date.now() : null;
      }
      if (req.priority !== undefined) {
        if (!WORK_PRIORITIES.includes(req.priority)) {
          throw new Error('[ipc] schedule.update: priority is invalid');
        }
        patch.priority = req.priority;
      }
      const startsAt =
        req.startsAt !== undefined
          ? normalizeScheduleTimestamp(req.startsAt, 'startsAt', true)
          : current.startsAt;
      const endsAt =
        req.endsAt !== undefined
          ? normalizeScheduleTimestamp(req.endsAt, 'endsAt', false)
          : current.endsAt;
      if (startsAt === null) {
        throw new Error('[ipc] schedule.update: startsAt is required');
      }
      if (endsAt !== null && endsAt < startsAt) {
        throw new Error('[ipc] schedule.update: endsAt must be after startsAt');
      }
      if (req.startsAt !== undefined) patch.startsAt = startsAt;
      if (req.endsAt !== undefined) patch.endsAt = endsAt;
      if (req.reminderAt !== undefined) {
        patch.reminderAt = normalizeScheduleTimestamp(req.reminderAt, 'reminderAt', false);
      }
      if (req.ticketId !== undefined)
        patch.ticketId = normalizeOptionalId(req.ticketId, 'ticketId');
      if (req.projectId !== undefined) {
        patch.projectId = normalizeOptionalId(req.projectId, 'projectId');
      }
      if (req.goalId !== undefined) patch.goalId = normalizeOptionalId(req.goalId, 'goalId');
      if (req.assigneeId !== undefined && req.assigneeId !== current.assigneeId) {
        patch.assigneeId = normalizeOptionalId(req.assigneeId, 'assigneeId');
      }
      const { ticketId, projectId, goalId, assigneeId: employeeId } = patch;
      validateLinks(
        current.companyId,
        { ticketId, projectId, goalId, employeeId },
        'schedule.update',
      );

      const patchedKeys = Object.keys(patch);
      let { wakeupRequestId } = current;
      if (needsNewWakeup(current, patch)) {
        orchestrator.callOff({ scheduleItemId: current.id });
        // The change and the wakeup for it, or neither: what is planned always comes.
        wakeupRequestId = runInTransaction(() => {
          scheduleItemsRepo.update(req.scheduleItemId, { ...patch, wakeupRequestId: null });
          return attachWakeupIfNeeded(req.scheduleItemId);
        });
        // One that cannot be cancelled starts nothing: the entry waits for another by now.
        cancelScheduleWakeup(current.wakeupRequestId);
      } else {
        scheduleItemsRepo.update(req.scheduleItemId, patch);
      }

      emitUserAuditEvent('schedule.updated', current.companyId, {
        scheduleItemId: req.scheduleItemId,
        title: patch.title ?? current.title,
        patchedKeys,
        wakeupRequestId,
        updatedAt: Date.now(),
      });
    },

    async scheduleComplete(req) {
      if (typeof req.scheduleItemId !== 'string' || req.scheduleItemId.length === 0) {
        throw new Error('[ipc] schedule.complete: scheduleItemId is required');
      }
      const item = scheduleItemsRepo.getById(req.scheduleItemId);
      if (!item) {
        throw new Error(`[ipc] schedule.complete: schedule item not found: ${req.scheduleItemId}`);
      }
      assertCompanyActive(companiesRepo, item.companyId, 'schedule.complete');
      callOffScheduled(item);
      const completedAt = Date.now();
      scheduleItemsRepo.update(req.scheduleItemId, {
        status: 'completed',
        completedAt,
        wakeupRequestId: null,
      });
      emitUserAuditEvent('schedule.completed', item.companyId, {
        scheduleItemId: req.scheduleItemId,
        title: item.title,
        completedAt,
      });
    },

    async scheduleDelete(req) {
      if (typeof req.scheduleItemId !== 'string' || req.scheduleItemId.length === 0) {
        throw new Error('[ipc] schedule.delete: scheduleItemId is required');
      }
      const item = scheduleItemsRepo.getById(req.scheduleItemId);
      if (!item) {
        throw new Error(`[ipc] schedule.delete: schedule item not found: ${req.scheduleItemId}`);
      }
      assertCompanyActive(companiesRepo, item.companyId, 'schedule.delete');
      callOffScheduled(item);
      scheduleItemsRepo.delete(req.scheduleItemId);
      emitUserAuditEvent('schedule.deleted', item.companyId, {
        scheduleItemId: req.scheduleItemId,
        title: item.title,
        deletedAt: Date.now(),
      });
    },
  };
}
