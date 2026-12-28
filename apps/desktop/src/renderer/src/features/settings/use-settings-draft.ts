import { useState } from 'react';

interface Draft<T> {
  /** The saved snapshot these changes were made on. */
  on: T | undefined;
  changes: Partial<T>;
}

/**
 * Settings as the screen should show them: what is saved, with a change laid on
 * top from the moment it is made until the next snapshot arrives. A change that
 * fails to save is taken off again, so a control never shows a setting that is
 * not in force.
 */
export function useSettingsDraft<T extends object>(
  saved: T | undefined,
  save: (changes: Partial<T>) => Promise<unknown>,
) {
  const [draft, setDraft] = useState<Draft<T>>({ on: undefined, changes: {} });
  const values = saved && draft.on === saved ? { ...saved, ...draft.changes } : saved;

  function set<K extends keyof T>(key: K, value: T[K]) {
    if (!values || values[key] === value) return;
    const change = { [key]: value } as unknown as Partial<T>;
    setDraft((current) => ({
      on: saved,
      changes: current.on === saved ? { ...current.changes, ...change } : change,
    }));
    save(change).catch(() => {
      // The mutation carries the error to the screen; here the value goes back.
      setDraft(({ on, changes: { [key]: _failed, ...rest } }) => ({
        on,
        changes: rest as unknown as Partial<T>,
      }));
    });
  }

  return { values, set };
}
