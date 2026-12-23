/**
 * Local-time conversions for `<input type="date">` and `<input type="time">`.
 *
 * `new Date('2027-02-08')` parses as midnight UTC, which is the day before in
 * the Americas. Everything here goes through the local calendar instead.
 */

const pad = (value: number) => String(value).padStart(2, '0');

/** Timestamp to the `YYYY-MM-DD` a date field expects. Empty when unset. */
export function toDateInput(timestamp: number | null | undefined): string {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Timestamp to the `HH:MM` a time field expects. Empty when unset. */
export function toTimeInput(timestamp: number | null | undefined): string {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Date field, plus an optional `HH:MM` time field, to a timestamp. Dates alone land at noon. */
export function fromDateInput(date: string, time = '12:00'): number | null {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return null;
  const [hour = 12, minute = 0] = time.split(':').map(Number);
  const timestamp = new Date(year, month - 1, day, hour, minute).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
}
