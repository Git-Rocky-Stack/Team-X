/**
 * Reading the JSON text columns. A damaged value reads as nothing instead of
 * throwing: one bad row must not take a whole list or a running turn with it.
 */

import type { CompanySettings } from '@team-x/shared-types';

function parse(raw: string | null | undefined): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** The stored object, or null when there is none. An array is not an object here. */
export function parseRecord(raw: string | null | undefined): Record<string, unknown> | null {
  const value = parse(raw);
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** The strings of a stored list. Anything else in it is left out. */
export function parseStringArray(raw: string | null | undefined): string[] {
  const value = parse(raw);
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

export function parseCompanySettings(raw: string | null | undefined): CompanySettings {
  return (parseRecord(raw) ?? {}) as CompanySettings;
}
