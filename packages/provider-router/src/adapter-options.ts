/** Every adapter takes these. */
export interface RequestOptions {
  /** Sends every request of the adapter, its repeats too. A caller can stop one here. */
  fetch?: typeof fetch;
}

/** Rejects a missing setting when the adapter is built, before a run is opened. */
export function requireText(adapter: string, name: string, value: unknown): void {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`[provider-router/${adapter}] ${name} is required and must be non-empty`);
  }
}
