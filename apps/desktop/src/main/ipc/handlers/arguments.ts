/**
 * Checks on the fields a request asks to store. Each returns the value typed,
 * or throws naming the channel and the field. `undefined` means the request
 * left the field out, `null` that it clears it.
 */

function refuse(channel: string, field: string, rule: string): never {
  throw new Error(`[ipc] ${channel}: ${field} ${rule}`);
}

/** Turns an optional field into one the request must carry. */
export function required<T>(value: T | null | undefined, channel: string, field: string): T {
  return value ?? refuse(channel, field, 'is required');
}

export function optionalText(value: unknown, channel: string, field: string): string | undefined {
  if (value === undefined || typeof value === 'string') return value;
  return refuse(channel, field, 'must be text');
}

/** Text that may be left out but not left blank. Trimmed. */
export function optionalTitle(value: unknown, channel: string, field: string): string | undefined {
  const text = optionalText(value, channel, field)?.trim();
  return text === '' ? refuse(channel, field, 'is required') : text;
}

export function optionalId(
  value: unknown,
  channel: string,
  field: string,
): string | null | undefined {
  if (value === undefined || value === null) return value;
  if (typeof value === 'string' && value.length > 0) return value;
  return refuse(channel, field, 'must be an id or null');
}

/** A list of ids, no longer than `max`. */
export function optionalIdList(
  value: unknown,
  channel: string,
  field: string,
  max: number,
): string[] | undefined {
  if (value === undefined) return undefined;
  const isId = (entry: unknown) => typeof entry === 'string' && entry.length > 0;
  if (Array.isArray(value) && value.length <= max && value.every(isId)) return value;
  return refuse(channel, field, `must be a list of at most ${max} ids`);
}

export function optionalTime(
  value: unknown,
  channel: string,
  field: string,
): number | null | undefined {
  if (value === undefined || value === null) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return refuse(channel, field, 'must be a date, in milliseconds');
}

export function optionalNumber(
  value: unknown,
  channel: string,
  field: string,
  max?: number,
): number | null | undefined {
  if (value === undefined || value === null) return value;
  if (typeof value === 'number' && value >= 0 && value <= (max ?? Number.MAX_VALUE)) return value;
  return refuse(channel, field, `must be a number from 0${max === undefined ? '' : ` to ${max}`}`);
}

export function optionalChoice<T extends string>(
  value: unknown,
  choices: readonly T[],
  channel: string,
  field: string,
): T | undefined {
  if (value === undefined) return undefined;
  const choice = choices.find((candidate) => candidate === value);
  return choice ?? refuse(channel, field, `must be one of ${choices.join(', ')}`);
}

/** A JSON list of text, as the label columns store it. */
export function optionalJsonTextList(
  value: unknown,
  channel: string,
  field: string,
): string | undefined {
  if (value === undefined) return undefined;
  try {
    const parsed: unknown = JSON.parse(String(value));
    if (Array.isArray(parsed) && parsed.every((entry) => typeof entry === 'string')) {
      return String(value);
    }
  } catch {
    // Not JSON at all: refused below like any other wrong value.
  }
  return refuse(channel, field, 'must be a JSON list of text');
}

export function optionalFlag(value: unknown, channel: string, field: string): boolean | undefined {
  if (value === undefined || typeof value === 'boolean') return value;
  return refuse(channel, field, 'must be true or false');
}

/** A JSON object as text, as the `config_json` columns store it. */
export function optionalJsonObject(
  value: unknown,
  channel: string,
  field: string,
): string | undefined {
  if (value === undefined) return undefined;
  try {
    const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : null;
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return value as string;
    }
  } catch {
    // Not JSON at all: refused below like any other wrong value.
  }
  return refuse(channel, field, 'must be a JSON object');
}
