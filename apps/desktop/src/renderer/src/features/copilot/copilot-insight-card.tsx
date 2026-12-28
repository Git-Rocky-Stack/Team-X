import type {
  CopilotFeedbackSuggestion,
  CopilotInsight,
  CopilotSeverity,
  IpcIntentName,
} from '@team-x/shared-types';
import { useState } from 'react';

import { COPILOT_CATEGORY_LABEL, parseActionEntities } from './copilot-helpers.js';

import { Lamp, type LampTone } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useCommandExecute } from '@/hooks/use-command.js';
import { useDismissCopilotInsight } from '@/hooks/use-copilot.js';
import { errorMessage } from '@/lib/errors.js';
import { cn } from '@/lib/utils.js';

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
        {insight.actionSuggestion && insight.actionIntent && !isDashboard ? (
          <InsightAction
            insight={insight}
            intent={insight.actionIntent as IpcIntentName}
            label={insight.actionSuggestion}
          />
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

/** Runs what the Copilot suggests. Main refuses risky commands until a person confirms them here. */
function InsightAction({
  insight,
  intent,
  label,
}: {
  insight: CopilotInsight;
  intent: IpcIntentName;
  label: string;
}) {
  const execute = useCommandExecute();
  const [question, setQuestion] = useState<{ text: string; destructive: boolean } | null>(null);
  const outcome = execute.data;
  const error = execute.error ?? (outcome?.kind === 'error' ? outcome.message : null);

  function run(confirmed: boolean) {
    execute.mutate(
      {
        intent,
        entities: parseActionEntities(insight.actionEntitiesJson),
        companyId: insight.companyId,
        confirmed,
        // Audit tells the Copilot's suggestions apart from typed commands by this.
        actorId: 'copilot',
      },
      {
        onSuccess: (result) =>
          setQuestion(
            result.kind === 'needs_confirmation'
              ? { text: result.summary, destructive: result.gateKind !== 'write-side' }
              : null,
          ),
      },
    );
  }

  return (
    <div className="mt-3 space-y-2">
      {question ? (
        <>
          <p className="text-body-sm text-hold">{question.text}</p>
          <div className="flex gap-1">
            <Button size="xs" variant="outline" onClick={() => setQuestion(null)}>
              Cancel
            </Button>
            <Button
              size="xs"
              variant={question.destructive ? 'destructive' : 'default'}
              disabled={execute.isPending}
              onClick={() => run(true)}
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
          onClick={() => run(false)}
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
