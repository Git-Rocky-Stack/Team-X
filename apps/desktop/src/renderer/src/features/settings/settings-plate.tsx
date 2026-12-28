import type { ReactNode } from 'react';

import { Lamp, type LampTone, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { errorMessage } from '@/lib/errors.js';

interface LoadedProps<T> {
  query: { data: T | undefined; isError: boolean; error: unknown; refetch: () => unknown };
  /** What is loading, as it reads mid-sentence: "backups", "MCP servers". */
  what: string;
  children: (data: T) => ReactNode;
}

/** The loading and failed displays of a query; its children once there is something to show. */
export function Loaded<T>({ query, what, children }: LoadedProps<T>) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (!query.isError) return <SubviewState state="loading" title={`Loading ${what}`} />;
  return (
    <SubviewState
      state="error"
      title={`${what.charAt(0).toUpperCase()}${what.slice(1)} could not be loaded`}
      description={errorMessage(query.error)}
      action={
        <Button size="xs" variant="outline" onClick={() => void query.refetch()}>
          Retry
        </Button>
      }
    />
  );
}

export interface SaveState {
  isPending: boolean;
  isSuccess: boolean;
  isError: boolean;
  error: unknown;
}

/** Whether the last change was written, or null before anything changes. */
function saveLamp(saves: readonly SaveState[]): { label: string; tone: LampTone } | null {
  if (saves.some((save) => save.isError)) return { label: 'Not saved', tone: 'fault' };
  if (saves.some((save) => save.isPending)) return { label: 'Saving', tone: 'hold' };
  if (saves.some((save) => save.isSuccess)) return { label: 'Saved', tone: 'go' };
  return null;
}

interface SettingsPlateProps<T> {
  title: string;
  query: { isError: boolean; error: unknown; refetch: () => unknown };
  /** What the plate shows, from `useSettingsDraft`; undefined until it has loaded. */
  values: T | undefined;
  /** The mutations behind its controls. */
  saves: readonly SaveState[];
  children: (values: T) => ReactNode;
}

/** A plate of controls that save themselves: it loads, reports each save, and says why one failed. */
export function SettingsPlate<T>({ title, query, values, saves, children }: SettingsPlateProps<T>) {
  const failed = saves.find((save) => save.isError);
  const lamp = saveLamp(saves);
  return (
    <Plate title={title} action={lamp ? <Lamp {...lamp} /> : null} bodyClassName="space-y-4">
      <Loaded
        query={{
          data: values,
          isError: query.isError,
          error: query.error,
          refetch: query.refetch,
        }}
        what="settings"
      >
        {children}
      </Loaded>
      <FormError error={failed?.error} />
      {/* Announced only if it is already there when its text changes, so it always is. */}
      <output className="sr-only">{lamp?.tone === 'go' ? `${title} saved` : null}</output>
    </Plate>
  );
}
