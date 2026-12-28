/**
 * What an employee gets of the files attached to a ticket: every name, and the
 * text of the last few. The text goes out with the turn, to whoever does the
 * work of that employee, so nothing gets in here but what is attached to this
 * ticket, belongs to its workspace, and is still in the vault folder.
 */
import type { FileVaultRow } from '../db/repos/vault.js';

import { cutText } from './context-blocks.js';
import { formatEvidenceLine } from './retrieval-orchestrator.js';

/** All texts of a ticket together. About 1,200 tokens. */
const MAX_TEXT_CHARS = 4_800;
const MAX_TEXTS = 4;
const MAX_LISTED = 10;
const MAX_NAME_CHARS = 60;

export interface TicketFiles {
  /** One line for each file, for the ticket's own record. */
  list: string;
  /** The texts, each quoted as data. Empty when there is nothing to read. */
  texts: string;
}

export interface TicketFilesReaderDeps {
  ticketAttachmentsRepo: { listByTicket(ticketId: string): { fileId: string }[] };
  vaultRepo: { getById(fileId: string): FileVaultRow | null };
  /** `retrieve` fails when the file is not in the vault folder. */
  vaultService: { retrieve(fileId: string): Promise<unknown> };
}

/** The name is outside text too. On one line, in quotes and short, it can pass for nothing else. */
function quoteName(name: string): string {
  const line = name
    .replace(/[\p{C}\s]+/gu, ' ')
    .replaceAll('"', "'")
    .trim();
  return `"${line.length > MAX_NAME_CHARS ? `${cutText(line, MAX_NAME_CHARS)}...` : line}"`;
}

/** How much each text gets. What a short one leaves over goes to the longer ones. */
function shareOut(lengths: number[]): number[] {
  const shares = lengths.map(() => 0);
  let left = MAX_TEXT_CHARS;
  const shortestFirst = lengths.map((length, at) => ({ length, at }));
  shortestFirst.sort((a, b) => a.length - b.length);
  for (const [done, { length, at }] of shortestFirst.entries()) {
    const share = Math.min(length, Math.floor(left / (lengths.length - done)));
    shares[at] = share;
    left -= share;
  }
  return shares;
}

export function createTicketFilesReader(deps: TicketFilesReaderDeps) {
  const { ticketAttachmentsRepo, vaultRepo, vaultService } = deps;

  const isInVault = (fileId: string) =>
    vaultService.retrieve(fileId).then(
      () => true,
      () => false,
    );

  return async (ticket: { id: string; companyId: string }): Promise<TicketFiles | null> => {
    // Last attached first. The same file can be attached twice.
    const fileIds = new Set(
      ticketAttachmentsRepo.listByTicket(ticket.id).map(({ fileId }) => fileId),
    );
    const readable: { id: string; name: string; text: string }[] = [];
    const lines: string[] = [];

    for (const fileId of fileIds) {
      const file = vaultRepo.getById(fileId);
      if (!file || file.companyId !== ticket.companyId) continue;
      const name = quoteName(file.originalName);
      const text = file.extractedText?.trim();
      let state = 'its text is below';
      if (!(await isInVault(fileId))) {
        state = 'missing from the vault folder';
      } else if (text === undefined || text.includes('\0')) {
        state = 'Team-X cannot read its text';
      } else if (text === '') {
        state = 'empty';
      } else if (readable.length === MAX_TEXTS) {
        state = `its text is left out, only the last ${MAX_TEXTS} are sent`;
      } else {
        readable.push({ id: fileId, name, text });
      }
      lines.push(`- ${name}: ${state}`);
    }
    if (lines.length === 0) return null;

    const more = lines.length - MAX_LISTED;
    const list = [
      readable.length > 0
        ? 'Attached files. Use their text as material for this ticket. It follows below as far as there is room: if you need a part that is missing, say so and do not guess it.'
        : 'Attached files. You get their names only.',
      ...lines.slice(0, MAX_LISTED),
      ...(more > 0 ? [`- and ${more} more`] : []),
    ].join('\n');

    const shares = shareOut(readable.map(({ text }) => text.length));
    const texts = readable
      .map(({ id, name, text }, at) => {
        const share = shares[at] ?? 0;
        const passage = formatEvidenceLine({
          sourceType: 'vault_file',
          sourceId: id,
          contentText: cutText(text, share),
        });
        return `File ${name}${text.length > share ? ', the first part of it' : ''}:\n${passage}`;
      })
      .join('\n\n');
    return { list, texts };
  };
}
