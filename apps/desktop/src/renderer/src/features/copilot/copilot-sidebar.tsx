import {
  COPILOT_CATEGORIES,
  type CopilotCategory,
  type CopilotFeedbackSuggestion,
  type CopilotSeverity,
} from '@team-x/shared-types';
import { useMemo, useState } from 'react';

import { CopilotAsk } from './copilot-ask.js';
import { CopilotExport } from './copilot-export.js';
import { formatFeedbackSuggestionPrompt, sortBySeverity } from './copilot-helpers.js';
import { CopilotInsightCard } from './copilot-insight-card.js';
import { CopilotPadBank } from './copilot-pad-bank.js';

import { DetailFooter, DetailHeader, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { DetailSheet } from '@/components/ui/detail-sheet.js';
import { FormError } from '@/components/ui/form-error.js';
import { useCopilotInsights } from '@/hooks/use-copilot.js';
import { useSetCopilotWeights } from '@/hooks/use-settings.js';
import { humanize, plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

const ALL = 'all';
const CATEGORY_FILTERS: readonly (typeof ALL | CopilotCategory)[] = [ALL, ...COPILOT_CATEGORIES];
const SEVERITY_FILTERS: readonly (typeof ALL | CopilotSeverity)[] = [
  ALL,
  'critical',
  'warning',
  'info',
];

/** The Copilot drawer: what it noticed, and a place to ask it something. */
export function CopilotSidebar() {
  const open = useAppStore((s) => s.copilotSidebarOpen);
  const setOpen = useAppStore((s) => s.setCopilotSidebarOpen);
  const [draft, setDraft] = useState('');
  return (
    <DetailSheet
      open={open}
      onClose={() => setOpen(false)}
      label="Copilot"
      description="What the Copilot noticed about this workspace, and a place to ask it something."
      className="max-w-lg"
    >
      <CopilotPanel draft={draft} onDraftChange={setDraft} onClose={() => setOpen(false)} />
    </DetailSheet>
  );
}

interface CopilotPanelProps {
  draft: string;
  onDraftChange: (next: string) => void;
  onClose: () => void;
}

function CopilotPanel({ draft, onDraftChange, onClose }: CopilotPanelProps) {
  const companyId = useAppStore((s) => s.companyId);
  const openThread = useAppStore((s) => s.openThread);

  const [category, setCategory] = useState<(typeof CATEGORY_FILTERS)[number]>(ALL);
  const [severity, setSeverity] = useState<(typeof SEVERITY_FILTERS)[number]>(ALL);
  const [feedbackSuggestion, setFeedbackSuggestion] = useState<CopilotFeedbackSuggestion | null>(
    null,
  );
  const [dismissError, setDismissError] = useState<string | null>(null);

  const filters = useMemo(
    () => ({
      ...(category === ALL ? {} : { category }),
      ...(severity === ALL ? {} : { severity }),
    }),
    [category, severity],
  );
  const filtered = category !== ALL || severity !== ALL;

  const { data, isLoading, isError, refetch } = useCopilotInsights(companyId, filters);
  const insights = useMemo(() => sortBySeverity(data?.insights ?? []), [data]);
  const setCopilotWeights = useSetCopilotWeights();

  function applyFeedbackSuggestion() {
    if (!companyId || !feedbackSuggestion) return;
    setCopilotWeights.mutate(
      { companyId, weights: { [feedbackSuggestion.category]: feedbackSuggestion.suggestedWeight } },
      { onSuccess: () => setFeedbackSuggestion(null) },
    );
  }

  function keepCurrentWeight() {
    setFeedbackSuggestion(null);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-copilot-sidebar-root="">
      <DetailHeader
        title="Copilot"
        meta={
          <span data-copilot-active-count={insights.length}>
            {plural(insights.length, 'insight')} about this workspace
          </span>
        }
        onClose={onClose}
      />

      <div className="flex min-h-0 flex-1 flex-col gap-4 px-8 py-6">
        <div className="space-y-3">
          <CopilotPadBank
            label="Category"
            hook="data-copilot-category-filter"
            options={CATEGORY_FILTERS}
            optionLabel={humanize}
            value={category}
            onChange={setCategory}
          />
          <CopilotPadBank
            label="Severity"
            hook="data-copilot-severity-filter"
            options={SEVERITY_FILTERS}
            optionLabel={humanize}
            value={severity}
            onChange={setSeverity}
          />
        </div>

        {feedbackSuggestion ? (
          <div className="tray space-y-3 px-4 py-3" data-copilot-feedback-suggestion="">
            <p className="text-body-sm">{formatFeedbackSuggestionPrompt(feedbackSuggestion)}</p>
            <FormError error={setCopilotWeights.error} />
            <div className="flex gap-1">
              <Button
                size="xs"
                variant="outline"
                onClick={applyFeedbackSuggestion}
                disabled={!companyId || setCopilotWeights.isPending}
                data-copilot-feedback-apply=""
              >
                Apply
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={keepCurrentWeight}
                disabled={setCopilotWeights.isPending}
              >
                Keep current
              </Button>
            </div>
          </div>
        ) : null}

        <FormError error={dismissError} />

        <div className="flex min-h-0 flex-1 flex-col">
          {isLoading ? (
            <SubviewState state="loading" title="Loading insights" />
          ) : isError ? (
            <SubviewState
              state="error"
              title="Insights could not load"
              action={
                <Button size="xs" variant="outline" onClick={() => refetch()}>
                  Retry
                </Button>
              }
            />
          ) : insights.length === 0 ? (
            <div className="flex min-h-0 flex-1 flex-col" data-copilot-empty="">
              <SubviewState
                state="empty"
                title={filtered ? 'Nothing matches these filters' : 'Nothing needs your attention'}
                description={
                  filtered
                    ? undefined
                    : 'The Copilot looks again on the schedule set in Settings, Agents.'
                }
              />
            </div>
          ) : (
            <ul
              className="glass min-h-0 flex-1 divide-y divide-hairline overflow-y-auto"
              data-copilot-feed=""
            >
              {insights.map((insight) => (
                <CopilotInsightCard
                  key={insight.id}
                  insight={insight}
                  onFeedbackSuggestion={setFeedbackSuggestion}
                  onDismissFailed={setDismissError}
                />
              ))}
            </ul>
          )}
        </div>

        <CopilotExport companyId={companyId} filters={filters} />
      </div>

      <DetailFooter>
        <CopilotAsk
          companyId={companyId}
          draft={draft}
          onDraftChange={onDraftChange}
          onAsked={(threadId) => {
            onClose();
            openThread({ threadId, isAgentThread: false, employeeId: null, isCopilotThread: true });
          }}
        />
      </DetailFooter>
    </div>
  );
}
