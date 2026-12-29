import type {
  CopilotFeedbackSuggestion,
  CopilotInsight,
  CopilotSeverity,
  IpcExecuteRequest,
  IpcIntentName,
} from '@team-x/shared-types';
import { useRef, useState } from 'react';

import { COPILOT_CATEGORY_LABEL, parseActionEntities } from './copilot-helpers.js';

import { Lamp, type LampTone } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { resolveView } from '@/features/command/command-logic.js';
import { INTENT_LABELS } from '@/features/command/intent-labels.js';
import { useCommandExecute } from '@/hooks/use-command.js';
import { useDismissCopilotInsight } from '@/hooks/use-copilot.js';
import { errorMessage } from '@/lib/errors.js';
import { humanize } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';
import { useAppStore } from '@/store/app-store.js';

const SEVERITY_LAMP: Record<CopilotSeverity, { label: string; tone: LampTone }> = {
  critical: { label: 'Critical', tone: 'fault' },
  warning: { label: 'Warning', tone: 'hold' },
  info: { label: 'Info', tone: 'off' },
};

interface CopilotInsightCardProps {
  insight: CopilotInsight;
  /** `dashboard` clamps the detail to two lines and leaves the action to the drawer. */
  variant?: 'sidebar' | 'dashboard';
  onFeedbackSuggestion?: (suggestion: CopilotFeedbackSuggestion) => void;
  /** The row leaves the list as soon as Dismiss is pressed, so its owner has to report a failure. */
  onDismissFailed?: (message: string) => void;
}

/** One insight, as a row of a `ul.glass`. */
export function CopilotInsightCard({
  insight,
  variant = 'sidebar',
  onFeedbackSuggestion,
  onDismissFailed,
}: CopilotInsightCardProps) {
  const dismissMutation = useDismissCopilotInsight();
  const isDashboard = variant === 'dashboard';

  async function dismiss() {
    try {
      const result = await dismissMutation.mutateAsync({
        id: insight.id,
        companyId: insight.companyId,
      });
      if (result.feedbackSuggestion && onFeedbackSuggestion) {
        onFeedbackSuggestion(result.feedbackSuggestion);
      }
    } catch (error) {
      onDismissFailed?.(errorMessage(error, `"${insight.title}" could not be dismissed.`));
    }
  }

  return (
    <li
      data-copilot-insight-id={insight.id}
      data-copilot-category={insight.category}
      data-copilot-severity={insight.severity}
      className="flex items-start gap-3 px-4 py-3"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3">
          <Lamp {...SEVERITY_LAMP[insight.severity]} />
          <span className="text-silk text-muted-foreground">
            {COPILOT_CATEGORY_LABEL[insight.category]}
          </span>
        </div>
        <h3 className="mt-1 text-body-strong">{insight.title}</h3>
        <p className={cn('mt-1 text-caption text-muted-foreground', isDashboard && 'line-clamp-2')}>
          {insight.detail}
        </p>
        {insight.actionSuggestion && !isDashboard ? (
          <Suggestion insight={insight} text={insight.actionSuggestion} />
        ) : null}
      </div>
      <Button
        variant="outline"
        size="xs"
        onClick={dismiss}
        disabled={dismissMutation.isPending}
        aria-label={`Dismiss insight: ${insight.title}`}
      >
        Dismiss
      </Button>
    </li>
  );
}

/** What the Copilot suggests: a button when it can run, otherwise a line of text. */
function Suggestion({ insight, text }: { insight: CopilotInsight; text: string }) {
  const intent = insight.actionIntent as IpcIntentName | null;
  const entities = parseActionEntities(insight.actionEntitiesJson);
  const isDeadEnd = intent === 'show_view' && resolveView(entities.view ?? '') === null;
  if (intent === null || isDeadEnd) return <p className="mt-3 text-body-sm">{text}</p>;
  return (
    <InsightAction
      label={text}
      request={{
        intent,
        entities,
        companyId: insight.companyId,
        // Audit tells the Copilot's suggestions apart from typed commands by this.
        actorId: 'copilot',
        // Here the words on the button are the task.
        ...(intent === 'complex_request' ? { rawText: text } : {}),
      }}
    />
  );
}

/**
 * Runs what the Copilot suggests. A model wrote it, so every text it will use is on the card before
 * anyone presses the button. Main refuses risky commands until a person confirms them here.
 */
function InsightAction({ label, request }: { label: string; request: IpcExecuteRequest }) {
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setCopilotSidebarOpen = useAppStore((s) => s.setCopilotSidebarOpen);
  const execute = useCommandExecute();
  // Set at once, so that a double click does not run it twice.
  const isRunning = useRef(false);
  // The insight can be replaced by a newer one meanwhile. Confirm runs what was asked about.
  const [question, setQuestion] = useState<{
    text: string;
    destructive: boolean;
    label: string;
    about: IpcExecuteRequest;
  } | null>(null);
  const texts = Object.entries(request.entities);
  const outcome = execute.data;
  const error = execute.error ?? (outcome?.kind === 'error' ? outcome.message : null);

  function run(command: IpcExecuteRequest, confirmed: boolean) {
    if (isRunning.current) return;
    isRunning.current = true;
    execute.mutate(
      { ...command, confirmed },
      {
        onSuccess: (result) => {
          setQuestion(
            result.kind === 'needs_confirmation'
              ? {
                  text: result.summary,
                  destructive: result.gateKind !== 'write-side',
                  label,
                  about: command,
                }
              : null,
          );
          const view = command.intent === 'show_view' && resolveView(command.entities.view ?? '');
          if (result.kind === 'ok' && view) {
            setActiveView(view);
            setCopilotSidebarOpen(false);
          }
        },
        onSettled: () => {
          isRunning.current = false;
        },
      },
    );
  }

  return (
    <div className="mt-3 space-y-2">
      <p className="text-silk text-muted-foreground">{INTENT_LABELS[request.intent]}</p>
      {texts.length > 0 ? (
        <dl>
          {texts.map(([key, value]) => (
            <div key={key} className="flex gap-3 py-0.5">
              <dt className="w-24 shrink-0 text-caption text-muted-foreground">{humanize(key)}</dt>
              <dd className="min-w-0 whitespace-pre-wrap break-words text-body-sm">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {question ? (
        <>
          <p className="text-body-sm">{question.label}</p>
          <p className="text-body-sm text-hold">{question.text}</p>
          <div className="flex gap-1">
            <Button size="xs" variant="outline" onClick={() => setQuestion(null)}>
              Cancel
            </Button>
            <Button
              size="xs"
              variant={question.destructive ? 'destructive' : 'default'}
              disabled={execute.isPending}
              onClick={() => run(question.about, true)}
            >
              {execute.isPending ? 'Running…' : 'Confirm'}
            </Button>
          </div>
        </>
      ) : (
        <Button
          size="xs"
          variant="outline"
          className="h-auto min-h-8 whitespace-normal py-1 text-left"
          disabled={execute.isPending}
          onClick={() => run(request, false)}
        >
          {label}
        </Button>
      )}
      <FormError error={error} />
      {outcome?.kind === 'ok' ? (
        <output className="block text-caption text-muted-foreground">
          {outcome.runId
            ? 'The Copilot is working on it. Its transcript is in Chat.'
            : outcome.summary}
        </output>
      ) : null}
    </div>
  );
}
