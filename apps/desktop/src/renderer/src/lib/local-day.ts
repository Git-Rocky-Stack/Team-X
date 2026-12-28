/** Midnight at the start of the local calendar day. */
export function startOfDay(value: number): number {
  const date = new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Calendar arithmetic, not milliseconds: a day is 23 or 25 hours when clocks change. */
export function addDays(value: number, days: number): number {
  const date = new Date(value);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

/** The last millisecond of the local calendar day. */
export function endOfDay(value: number): number {
  return addDays(startOfDay(value), 1) - 1;
}
