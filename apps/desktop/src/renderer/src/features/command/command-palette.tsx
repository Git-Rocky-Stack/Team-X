import type { IpcExecuteResult, IpcIntentName, IpcParseResult } from '@team-x/shared-types';
import {
  type ComponentProps,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {
  parsedEntities,
  parsedIntent,
  resolveView,
  slashView,
  stepHistory,
  undoableTicketId,
  withChoice,
} from './command-logic.js';
import { PaletteReadout, type ReadoutState } from './palette-readout.js';
import { StepLog } from './step-log.js';

import { Glass, Notice } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Input } from '@/components/ui/input.js';
import { useCommandExecute, useCommandHistory, useCommandParse } from '@/hooks/use-command.js';
import { errorMessage } from '@/lib/errors.js';
import { humanize } from '@/lib/format.js';
import { ipc } from '@/lib/ipc.js';
import { type ActiveView, useAppStore } from '@/store/app-store.js';

/** Every destination, in the order of the left rail. `/show` lists and opens these. */
const SHOW_VIEW_LITERALS: readonly ActiveView[] = [
  'dashboard',
  'autonomy',
  'org',
  'projects',
  'tickets',
  'meetings',
  'chat',
  'files',
  'telemetry',
  'audit',
  'models',
  'settings',
  'user-guide',
];

/**
 * How long an answer has to be on the screen before Enter counts again. A fast model answers between
 * the two presses of a double Enter, and the second one would run a reading nobody has seen.
 */
const TIME_TO_SEE_MS = 400;

/** What a command did, told by a `Notice` once the palette has closed. */
type Outcome = Pick<ComponentProps<typeof Notice>, 'message' | 'failed' | 'onUndo'>;

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
}

export function CommandPalette({ open, onOpenChange, companyId }: CommandPaletteProps) {
  const [notice, setNotice] = useState<Outcome | null>(null);
  const dismissNotice = useCallback(() => setNotice(null), []);
  // Lives above the dialog so a command still reports back when the palette closes before it ends.
  const execution = useCommandExecute();
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          instant
          showClose={false}
          className="max-w-2xl"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).querySelector('input')?.focus();
          }}
        >
          <DialogTitle className="sr-only">Command palette</DialogTitle>
          <DialogDescription className="sr-only">
            Type what you want done and press Enter. The palette shows how it reads the command, and
            Enter again runs it.
          </DialogDescription>
          {/* Radix unmounts the content on close, so every opening starts clean. */}
          <PaletteSession
            companyId={companyId}
            execution={execution}
            onClose={() => onOpenChange(false)}
            onNotice={setNotice}
          />
        </DialogContent>
      </Dialog>
      {notice ? <Notice {...notice} onDismiss={dismissNotice} /> : null}
    </>
  );
}

interface PaletteSessionProps {
  companyId: string | null;
  execution: ReturnType<typeof useCommandExecute>;
  onClose: () => void;
  onNotice: (outcome: Outcome) => void;
}

function PaletteSession({ companyId, execution, onClose, onNotice }: PaletteSessionProps) {
  const [text, setText] = useState('');
  const [reading, setReading] = useState(false);
  /** Kept with what it answers: a reading of other text, or for another workspace, must never run. */
  const [parsed, setParsed] = useState<{
    text: string;
    companyId: string;
    result: IpcParseResult;
  } | null>(null);
  const [failure, setFailure] = useState<{ title: string; message: string } | null>(null);
  const [selectedOption, setSelectedOption] = useState(0);
  /** The options picked for this text, until it changes. `unseen` are those the text does not show. */
  const [choice, setChoice] = useState<{ ids: string[]; unseen: string[] } | null>(null);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const [run, setRun] = useState<{ runId: string; threadId: string } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const activeView = useAppStore((s) => s.activeView);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const openThread = useAppStore((s) => s.openThread);

  const { mutate: parse, reset: dropAnswer } = useCommandParse();
  const { mutate: execute, isPending: executing } = execution;
  const { data: history = [] } = useCommandHistory(companyId);

  const command = text.trim();
  const isSlash = command.startsWith('/');
  const result = parsed?.text === command && parsed.companyId === companyId ? parsed.result : null;

  /** When the reading or the error on the screen appeared. */
  const answeredAt = useRef(Number.NEGATIVE_INFINITY);
  useLayoutEffect(() => {
    if (result || failure) answeredAt.current = performance.now();
  }, [result, failure]);

  /**
   * Sends a command to the model to be read. Only Enter, Retry and a picked option come here:
   * nothing is sent while someone types.
   */
  function read(words: string, chosenIds?: string[]) {
    if (!companyId || words.length === 0) return;
    setFailure(null);
    setParsed(null);
    setReading(true);
    parse(
      { text: words, companyId, currentView: activeView, chosenIds },
      {
        onSuccess: (next) => {
          setParsed({ text: words, companyId, result: next });
          setSelectedOption(0);
        },
        onError: (error) =>
          setFailure({
            title: 'Not understood',
            message: errorMessage(error, 'The command could not be read.'),
          }),
        onSettled: () => setReading(false),
      },
    );
  }

  /**
   * Every change of the text goes through here. What was read, chosen or failed belongs to the old
   * text and ends with it, and so does an answer that is still on its way.
   */
  function edit(next: string, recalled: number | null = null) {
    dropAnswer();
    setReading(false);
    setParsed(null);
    setFailure(null);
    setChoice(null);
    setText(next);
    setHistoryIndex(recalled);
  }

  function replaceText(next: string) {
    edit(next);
    inputRef.current?.focus();
  }

  function report(next: Outcome) {
    onNotice(next);
    if (mountedRef.current) onClose();
  }

  function fail(title: string, message: string) {
    if (mountedRef.current) setFailure({ title, message });
    else onNotice({ message: `${title}. ${message}`, failed: true });
  }

  function openView(view: ActiveView) {
    setActiveView(view);
    report({ message: `Opened ${humanize(view)}.` });
  }

  function finish(
    done: Extract<IpcExecuteResult, { kind: 'ok' }>,
    entities: Record<string, string>,
  ) {
    if (done.runId && done.threadId) {
      if (mountedRef.current) setRun({ runId: done.runId, threadId: done.threadId });
      else onNotice({ message: 'The Copilot is working on it. Its transcript is in Chat.' });
      return;
    }
    if (done.intent === 'show_view') {
      const view = resolveView(entities.view ?? '');
      if (view) openView(view);
      else fail('No such view', `Nothing here is called "${entities.view}".`);
      return;
    }
    const ticketId = undoableTicketId(done);
    report({
      message: done.summary,
      onUndo: ticketId
        ? () => {
            ipc.tickets.close(ticketId).then(
              () => onNotice({ message: 'Undone. The new ticket is closed.' }),
              (error) =>
                onNotice({
                  message: errorMessage(error, 'The ticket is still open.'),
                  failed: true,
                }),
            );
          }
        : undefined,
    });
  }

  function runCommand(intent: IpcIntentName, entities: Record<string, string>, confirmed: boolean) {
    if (!companyId || executing) return;
    execute(
      { intent, entities, confirmed, companyId, rawText: command || undefined },
      {
        onSuccess: (outcome) => {
          if (outcome.kind === 'ok') {
            finish(outcome, entities);
          } else if (outcome.kind === 'needs_confirmation') {
            setParsed({
              text: command,
              companyId,
              result: {
                kind: 'needs_confirmation',
                intent,
                entities,
                summary: outcome.summary,
                gateKind: outcome.gateKind,
                pending: {
                  intent,
                  entities,
                  rawText: command,
                  classifiedAt: new Date().toISOString(),
                },
              },
            });
          } else {
            fail('Did not run', outcome.message);
          }
        },
        onError: (error) => fail('Did not run', errorMessage(error, 'The command failed.')),
      },
    );
  }

  /** Puts the choice into the command and has it read again. Nothing runs until Enter. */
  function pickOption(index: number) {
    if (result?.kind !== 'needs_clarification') return;
    const option = result.options?.[index];
    if (option === undefined) return;
    const id = result.optionIds?.[index];
    const detail = result.optionDetails?.[index];
    const next = withChoice(result, option);
    const ids = [...(choice?.ids ?? []), ...(id === undefined ? [] : [id])];
    replaceText(next);
    setChoice({
      ids,
      unseen: [
        ...(choice?.unseen ?? []),
        ...(next === command || detail ? [detail ? `${option}, ${detail}` : option] : []),
      ],
    });
    read(next, ids);
  }

  /** What Enter does next: read the command, choose, move to Confirm, or run. */
  function submit() {
    if (isSlash) {
      const view = slashView(command);
      if (view) openView(view);
      else fail('No such view', 'Type /show and the name of a view.');
      return;
    }
    // Nobody runs a reading they have not seen, so an Enter that comes before it counts for nothing.
    if (reading) return;
    if (result === null) {
      read(command, choice?.ids);
      return;
    }
    if (failure) {
      // The run failed, not the reading. It comes back into view before it can run again.
      setFailure(null);
      return;
    }
    switch (result.kind) {
      case 'ready':
        runCommand(result.intent, result.entities, false);
        break;
      case 'needs_clarification':
        pickOption(selectedOption);
        break;
      case 'needs_confirmation':
        // Focus never moves here by itself: someone still typing would press Confirm by accident.
        confirmRef.current?.focus();
        break;
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter and the arrows belong to the keyboard while it composes a word, as for Japanese.
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      const isUnseen =
        (result || failure) && performance.now() - answeredAt.current < TIME_TO_SEE_MS;
      // A key held down would read and run in one press.
      if (!event.repeat && !isUnseen) submit();
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;

    const options = result?.kind === 'needs_clarification' ? (result.options ?? []) : [];
    if (options.length > 0) {
      event.preventDefault();
      setSelectedOption((index) =>
        event.key === 'ArrowDown'
          ? Math.min(index + 1, options.length - 1)
          : Math.max(index - 1, 0),
      );
      return;
    }
    if (historyIndex === null && text.length > 0) return;
    event.preventDefault();
    const next = stepHistory(
      historyIndex,
      event.key === 'ArrowUp' ? 'older' : 'newer',
      history.length,
    );
    edit(next === null ? '' : (history[next]?.text ?? ''), next);
  }

  function readoutState(): ReadoutState {
    if (failure) {
      return {
        kind: 'failed',
        ...failure,
        onRetry: isSlash
          ? undefined
          : () => {
              inputRef.current?.focus();
              submit();
            },
      };
    }
    if (isSlash) {
      const wanted = command.replace(/^\/(show)?\s*/i, '');
      const named = slashView(command);
      return {
        kind: 'views',
        views: named
          ? [named]
          : SHOW_VIEW_LITERALS.filter((view) => view.startsWith(wanted.toLowerCase())),
      };
    }
    if (!companyId) return { kind: 'no-workspace' };
    if (command.length === 0) {
      return { kind: 'history', entries: history };
    }
    if (reading) return { kind: 'reading' };
    return result ? { kind: 'parsed', result, selectedOption } : { kind: 'typed' };
  }

  if (run) {
    return (
      <StepLog
        runId={run.runId}
        threadId={run.threadId}
        onDismiss={onClose}
        onOpenThread={() => {
          openThread({
            threadId: run.threadId,
            isAgentThread: false,
            employeeId: null,
            isCopilotThread: true,
          });
          onClose();
        }}
      />
    );
  }

  return (
    <>
      <Input
        ref={inputRef}
        value={text}
        onChange={(event) => edit(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Type a command, such as hire a senior backend engineer"
        aria-label="Command input"
        autoComplete="off"
        spellCheck={false}
        className="h-12 px-4 text-body"
      />

      <Glass className="h-72 overflow-y-auto">
        {/* Always here, so that a screen reader hears it when a choice leaves the text as it was. */}
        <output className="block break-words px-4 text-body-sm [&:not(:empty)]:pt-3">
          {choice && choice.unseen.length > 0 ? `Chosen: ${choice.unseen.join('; ')}` : null}
        </output>
        <PaletteReadout
          state={readoutState()}
          onPickText={replaceText}
          onPickView={openView}
          onPickOption={pickOption}
        />
      </Glass>

      <footer className="flex min-h-9 items-center justify-between gap-4">
        {result?.kind === 'needs_confirmation' && !failure ? (
          <>
            <p className="text-caption text-muted-foreground">
              Enter moves to Confirm. Enter again runs it.
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => replaceText('')}>
                Cancel
              </Button>
              <Button
                ref={confirmRef}
                size="sm"
                variant={result.gateKind === 'write-side' ? 'default' : 'destructive'}
                disabled={executing}
                onKeyDown={(event) => {
                  // The press that moved the focus here must not also confirm when it is held down.
                  if (event.repeat) event.preventDefault();
                }}
                onClick={() => runCommand(parsedIntent(result), parsedEntities(result), true)}
              >
                {executing ? 'Running…' : 'Confirm'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-caption text-muted-foreground">
              {historyIndex === null
                ? 'Enter reads it, Enter again runs it. Up and Down recall earlier commands. /show opens a view.'
                : `Earlier command ${historyIndex + 1} of ${history.length}. Enter reads it, Enter again runs it.`}
            </p>
            <DialogClose asChild>
              <Button size="xs" variant="ghost">
                Close, Escape
              </Button>
            </DialogClose>
          </>
        )}
      </footer>
    </>
  );
}
