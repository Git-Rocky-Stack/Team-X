/**
 * One way to write each kind of value. Views used to carry private copies of
 * these, so the same timestamp read three different ways on three screens.
 *
 * Missing values are words, never dashes: `None` by default, or whatever the
 * caller says the absence means ("Never", "Not scheduled").
 */

export const NONE = 'None';

/** A machine string (`in_progress`, `managerSet`, `agent.wakeup`) as words: "In progress". */
export function humanize(value: string): string {
  const words = value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[._-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** `1 ticket`, `2 tickets`. Pass `pluralForm` when adding an s is not enough. */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? singular : pluralForm}`;
}

/** Dollars: `$12.40`; four places below a cent so small runs do not read as free. */
export function formatUsd(value: number | string | null | undefined, missing = NONE): string {
  if (value === null || value === undefined) return missing;
  const amount = typeof value === 'string' ? Number.parseFloat(value) : value;
  if (!Number.isFinite(amount)) return missing;
  const places = amount !== 0 && Math.abs(amount) < 0.01 ? 4 : 2;
  return `$${amount.toFixed(places)}`;
}

/** Counts for tight readouts: `940`, `12.4K`, `3.1M`. */
export function formatCompact(value: number | null | undefined, missing = NONE): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return missing;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
}

/** Decimal byte sizes, matching how model hubs and disks quote them. */
export function formatBytes(bytes: number | null | undefined, missing = 'Unknown'): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return missing;
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(0)} KB`;
  if (bytes < 1_000_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
}

/** Durations: `840 ms`, `2.4 s`. */
export function formatDuration(ms: number | null | undefined, missing = NONE): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return missing;
  return ms >= 1_000 ? `${(ms / 1_000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

type Instant = number | string | null | undefined;

/** Epoch milliseconds from either form the IPC layer sends, or null when absent or invalid. */
function toMs(value: Instant): number | null {
  if (value === null || value === undefined) return null;
  const ms = typeof value === 'string' ? Date.parse(value) : value;
  return Number.isFinite(ms) ? ms : null;
}

/** `Dec 23`, or `Jan 21, 2027` outside the current year. */
export function formatDate(value: Instant, missing = NONE): string {
  const ms = toMs(value);
  if (ms === null) return missing;
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** `2:05 PM`; seconds only where event order matters. */
export function formatTime(
  value: Instant,
  options: { seconds?: boolean; missing?: string } = {},
): string {
  const ms = toMs(value);
  if (ms === null) return options.missing ?? NONE;
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    ...(options.seconds ? { second: '2-digit' } : {}),
  });
}

/** `Dec 23, 2:05 PM`. */
export function formatDateTime(value: Instant, missing = NONE): string {
  return toMs(value) === null ? missing : `${formatDate(value)}, ${formatTime(value)}`;
}

/** `Just now`, `4m ago`, `3h ago`, `12d ago`, then a date. */
export function formatRelative(value: Instant, missing = 'Never', nowMs = Date.now()): string {
  const ms = toMs(value);
  if (ms === null) return missing;
  const seconds = Math.max(0, Math.round((nowMs - ms) / 1_000));
  if (seconds < 60) return 'Just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days < 30 ? `${days}d ago` : formatDate(ms);
}
