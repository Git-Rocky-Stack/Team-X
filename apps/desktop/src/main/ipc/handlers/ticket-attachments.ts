/**
 * IPC handlers — Ticket attachments: attach, list and remove files.
 * Split from tickets.ts (audit 2026-10-07 P1-7).
 */

import type { TicketAttachment } from '@team-x/shared-types';

import type { HandlerContext } from './context.js';
import type { IpcHandlers } from './contract.js';
import { HUMAN_USER_ID } from './deps.js';

export type TicketAttachmentsHandlers = Pick<
  IpcHandlers,
  'ticketsAttachFile' | 'ticketsDetachFile' | 'ticketsListAttachments'
>;

export function createTicketAttachmentsHandlers(ctx: HandlerContext): TicketAttachmentsHandlers {
  const { ticketsRepo, ticketAttachmentsRepo, vaultService, emitUserAuditEvent, validateLinks } =
    ctx;
  return {
    // -----------------------------------------------------------------------
    // Ticket attachment handlers (Phase 4 — M22)
    // -----------------------------------------------------------------------

    async ticketsAttachFile(req) {
      if (typeof req.ticketId !== 'string' || req.ticketId.length === 0) {
        throw new Error('[ipc] tickets.attachFile: ticketId is required');
      }
      if (typeof req.fileId !== 'string' || req.fileId.length === 0) {
        throw new Error('[ipc] tickets.attachFile: fileId is required');
      }

      // Fetch the ticket to thread companyId into the bus event + act as a
      // phantom-ticket-id validation guard (aborts before any repo write if
      // the ticketId does not resolve). Mirrors the `projects.linkTicket`
      // pattern from step f.
      const ticket = ticketsRepo.getById(req.ticketId);
      if (!ticket) {
        throw new Error(`[ipc] tickets.attachFile: ticket not found: ${req.ticketId}`);
      }

      validateLinks(ticket.companyId, { fileId: req.fileId }, 'tickets.attachFile');

      const attachmentId = ticketAttachmentsRepo.attach(req.ticketId, req.fileId, HUMAN_USER_ID);
      const attachedAt = Date.now();

      emitUserAuditEvent('ticket.attachmentAdded', ticket.companyId, {
        attachmentId,
        ticketId: req.ticketId,
        companyId: ticket.companyId,
        fileId: req.fileId,
        attachedBy: HUMAN_USER_ID,
        attachedAt,
      });

      return { attachmentId };
    },

    async ticketsDetachFile(req) {
      if (typeof req.ticketId !== 'string' || req.ticketId.length === 0) {
        throw new Error('[ipc] tickets.detachFile: ticketId is required');
      }
      if (typeof req.fileId !== 'string' || req.fileId.length === 0) {
        throw new Error('[ipc] tickets.detachFile: fileId is required');
      }

      // Fetch the ticket to thread companyId into the bus event + phantom-
      // id guard. Mirrors `projects.unlinkTicket` (step f).
      const ticket = ticketsRepo.getById(req.ticketId);
      if (!ticket) {
        throw new Error(`[ipc] tickets.detachFile: ticket not found: ${req.ticketId}`);
      }

      // Snapshot the attachmentId BEFORE the drop so the bus event can
      // carry the row identifier for renderer optimistic animations. If
      // no matching (ticketId, fileId) row exists, the detach is a no-op
      // but we still emit (empty-patch-still-emits discipline) with
      // `attachmentId: null` so optimistic-update renderer paths can
      // reconcile. Mirrors `companies.update` empty-patch emit (step e).
      const existing = ticketAttachmentsRepo
        .listByTicket(req.ticketId)
        .find((row) => row.fileId === req.fileId);
      const snapshotAttachmentId = existing?.id ?? null;

      ticketAttachmentsRepo.detachByFile(req.ticketId, req.fileId);
      emitUserAuditEvent('ticket.attachmentRemoved', ticket.companyId, {
        attachmentId: snapshotAttachmentId,
        ticketId: req.ticketId,
        companyId: ticket.companyId,
        fileId: req.fileId,
        removedAt: Date.now(),
      });
    },

    async ticketsListAttachments(req) {
      if (typeof req.ticketId !== 'string' || req.ticketId.length === 0) {
        throw new Error('[ipc] tickets.listAttachments: ticketId is required');
      }
      const rows = ticketAttachmentsRepo.listByTicket(req.ticketId);
      // Enrich with vault file metadata
      return rows.map((row): TicketAttachment => {
        const vaultFile = vaultService.get(row.fileId);
        return {
          id: row.id,
          ticketId: row.ticketId,
          fileId: row.fileId,
          attachedBy: row.attachedBy,
          attachedAt: row.attachedAt,
          fileName: vaultFile?.originalName,
          fileMimeType: vaultFile?.mimeType,
          fileSizeBytes: vaultFile?.sizeBytes,
        };
      });
    },
  };
}
