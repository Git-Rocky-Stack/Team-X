import type { MessageRow } from '../db/repos/messages.js';

/** Enough for the recent discussion without overflowing a small local model. */
const MAX_TRANSCRIPT_CHARS = 24_000;

export interface TranscriptNames {
  employees: { getById(id: string): { name: string } | null };
  /** What the human is called: the minutes say "You", an attendee reads something else. */
  human: string;
}

/** What was said, by name. Notices of the app and replies without text are left out. */
export function buildTranscript(
  rows: readonly MessageRow[],
  { employees, human }: TranscriptNames,
): string {
  return rows
    .filter((row) => row.authorKind !== 'system' && row.content.trim().length > 0)
    .map((row) => {
      const speaker =
        row.authorKind === 'user'
          ? human
          : (employees.getById(row.authorId)?.name ?? 'Former employee');
      return `**${speaker}:** ${row.content}`;
    })
    .join('\n\n');
}

/** Long meetings keep the latest part, where decisions tend to be made. */
export function clipTranscript(transcript: string): string {
  return transcript.length > MAX_TRANSCRIPT_CHARS
    ? `[earlier discussion truncated]\n\n${transcript.slice(-MAX_TRANSCRIPT_CHARS)}`
    : transcript;
}
