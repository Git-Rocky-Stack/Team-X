import type { IpcCommandHistoryEntry, IpcParseResult } from '@team-x/shared-types';
import type { ReactNode } from 'react';

import { parsedEntities, parsedIntent } from './command-logic.js';
import { INTENT_LABELS, intentLabel } from './intent-labels.js';

import { Lamp, type LampTone } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { formatRelative, humanize } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';
import type { ActiveView } from '@/store/app-store.js';

/** Everything the palette can show under its input. One at a time, always on the same display. */
export type ReadoutState =
  | { kind: 'no-workspace' }
  | { kind: 'typed' }
  | { kind: 'reading' }
  | { kind: 'failed'; title: string; message: string; onRetry?: () => void }
  | { kind: 'history'; entries: readonly IpcCommandHistoryEntry[] }
  | { kind: 'views'; views: readonly ActiveView[] }
  | { kind: 'parsed'; result: IpcParseResult; selectedOption: number };

interface PaletteReadoutProps {
  state: ReadoutState;
  onPickText: (text: string) => void;
  onPickView: (view: ActiveView) => void;
  onPickOption: (index: number) => void;
}

/** Offered until there is a history to show instead. */
const EXAMPLES = [
  'Hire a senior backend engineer',
  'File a bug ticket',
  'What is everyone working on?',
  'Show me the org chart',
] as const;

function Heading({ children }: { children: string }) {
  return <p className="px-4 pb-1 pt-3 text-silk text-muted-foreground">{children}</p>;
}

function Message({ children }: { children: string }) {
  return <p className="px-4 py-3 text-body-sm text-muted-foreground">{children}</p>;
}

/**
 * From the typed command to its reading, one place on the page: a screen reader hears what the
 * command was read as before the next Enter runs it.
 */
function Heard({ children }: { children: ReactNode }) {
  return <div aria-live="polite">{children}</div>;
}

export function PaletteReadout({
  state,
  onPickText,
  onPickView,
  onPickOption,
}: PaletteReadoutProps) {
  switch (state.kind) {
    case 'no-workspace':
      return <Message>Create a workspace first. Commands act on the open workspace.</Message>;

    case 'typed':
      return (
        <Heard>
          <Message>Press Enter to have it read. The text goes to your model provider.</Message>
        </Heard>
      );

    case 'reading':
      return (
        <Heard>
          <div className="px-4 py-3">
            <Lamp label="Reading" tone="live" />
          </div>
        </Heard>
      );

    case 'failed':
      return (
        <div role="alert" className="flex items-start gap-4 px-4 py-3">
          <div className="min-w-0 flex-1 space-y-1">
            <Lamp label={state.title} tone="fault" />
            <p className="break-words text-body-sm">{state.message}</p>
          </div>
          {state.onRetry ? (
            <Button size="xs" variant="outline" onClick={state.onRetry}>
              Retry
            </Button>
          ) : null}
        </div>
      );

    case 'history':
      if (state.entries.length === 0) {
        return (
          <>
            <Heading>Try one of these</Heading>
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                className="display-row text-body-sm"
                onClick={() => onPickText(example)}
              >
                {example}
              </button>
            ))}
          </>
        );
      }
      return (
        <>
          <Heading>Recent</Heading>
          {state.entries.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="display-row"
              onClick={() => onPickText(entry.text)}
            >
              <span className="min-w-0 flex-1 truncate text-body-sm">{entry.text}</span>
              <span className="shrink-0 text-caption text-muted-foreground">
                {intentLabel(entry.intent)}, {formatRelative(entry.executedAt)}
              </span>
            </button>
          ))}
        </>
      );

    case 'views':
      if (state.views.length === 0) {
        return <Message>No such view. The one slash command is /show, then a view name.</Message>;
      }
      return (
        <>
          <Heading>Open a view</Heading>
          {state.views.map((view) => (
            <button
              key={view}
              type="button"
              className="display-row"
              onClick={() => onPickView(view)}
            >
              <span className="flex-1 text-body-sm">{humanize(view)}</span>
              <span className="text-caption text-muted-foreground">
                {state.views.length === 1 ? 'Press Enter to open' : `/show ${view}`}
              </span>
            </button>
          ))}
        </>
      );

    case 'parsed':
      return (
        <Heard>
          <ParsedCommand
            result={state.result}
            selectedOption={state.selectedOption}
            onPickOption={onPickOption}
          />
        </Heard>
      );
  }
}

function understanding(result: IpcParseResult): { label: string; tone: LampTone } {
  switch (result.kind) {
    case 'ready':
      return { label: 'Ready', tone: 'go' };
    case 'needs_clarification':
      return { label: 'Needs detail', tone: 'hold' };
    case 'needs_confirmation':
      return { label: 'Needs you', tone: 'hold' };
  }
}

/** The palette's reading of the command: what it will do, to what, and whether it may. */
function ParsedCommand({
  result,
  selectedOption,
  onPickOption,
}: {
  result: IpcParseResult;
  selectedOption: number;
  onPickOption: (index: number) => void;
}) {
  const label = INTENT_LABELS[parsedIntent(result)];
  const entities = Object.entries(parsedEntities(result));
  return (
    <>
      <div className="flex items-center gap-4 border-b border-hairline px-4 py-3">
        <span aria-label={`Intent: ${label}`} className="glow text-body-strong">
          {label}
        </span>
        <Lamp className="ml-auto" {...understanding(result)} />
      </div>

      {entities.length > 0 ? (
        <dl className="border-b border-hairline px-4 py-2">
          {entities.map(([key, value]) => (
            <div
              key={key}
              aria-label={`Entity ${key}: ${value || 'not given'}`}
              className="flex gap-3 py-0.5"
            >
              <dt className="w-32 shrink-0 text-caption text-muted-foreground">{humanize(key)}</dt>
              <dd className="min-w-0 break-words text-body-sm">{value || 'Not given'}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {result.kind === 'ready' ? (
        <div className="space-y-1 px-4 py-3">
          <p className="break-words text-body-sm">{result.summary ?? `${label} is ready.`}</p>
          {result.intent === 'complex_request' ? (
            <p className="text-caption text-muted-foreground">
              The Copilot works through this step by step, and you can watch it here.
            </p>
          ) : null}
          <p className="text-caption text-muted-foreground">Press Enter to run</p>
        </div>
      ) : null}

      {result.kind === 'needs_clarification' ? (
        <>
          <p className="px-4 py-3 text-body-sm">{result.prompt}</p>
          {result.options?.map((option, index) => (
            <button
              key={result.optionIds?.[index] ?? option}
              type="button"
              aria-pressed={index === selectedOption}
              onClick={() => onPickOption(index)}
              className={cn(
                'display-row text-body-sm',
                index === selectedOption && 'display-row-active',
              )}
            >
              {option}{' '}
              {result.optionDetails?.[index] ? (
                <span className="text-caption text-muted-foreground">
                  {result.optionDetails[index]}
                </span>
              ) : null}
            </button>
          ))}
        </>
      ) : null}

      {result.kind === 'needs_confirmation' ? (
        <div className="space-y-1 px-4 py-3">
          <p className="text-body-sm text-hold">
            {result.gateKind === 'write-side'
              ? 'Confirm write-side agentic run'
              : 'Confirm destructive action'}
          </p>
          <p className="break-words text-body-sm">{result.summary}</p>
        </div>
      ) : null}
    </>
  );
}
