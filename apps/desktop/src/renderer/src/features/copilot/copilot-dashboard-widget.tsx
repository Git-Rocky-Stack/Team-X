import { useMemo, useState } from 'react';

import { pickDashboardTopN, sortBySeverity } from './copilot-helpers.js';
import { CopilotInsightCard } from './copilot-insight-card.js';

import { Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useCopilotInsights } from '@/hooks/use-copilot.js';
import { useAppStore } from '@/store/app-store.js';

/** The three most urgent insights. The rest are in the Copilot drawer. */
export function CopilotDashboardWidget() {
  const companyId = useAppStore((s) => s.companyId);
  const setOpen = useAppStore((s) => s.setCopilotSidebarOpen);
  const [dismissError, setDismissError] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useCopilotInsights(companyId);

  const sorted = useMemo(() => (data?.insights ? sortBySeverity(data.insights) : []), [data]);

  const { topN: topThree, hasMore, total } = pickDashboardTopN(sorted);

  return (
    <Plate
      data-copilot-widget=""
      title="Copilot insights"
      note={total > 0 ? `${total} active` : undefined}
      action={
        total > 0 ? (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => setOpen(true)}
            data-copilot-widget-view-all=""
          >
            {hasMore ? `View all ${total}` : 'Open Copilot'}
          </Button>
        ) : undefined
      }
    >
      {isLoading ? (
        <SubviewState state="loading" title="Loading insights" />
      ) : isError ? (
        <SubviewState
          state="error"
          title="Insights could not load"
          action={
            <Button type="button" size="xs" variant="outline" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      ) : total === 0 ? (
        <div data-copilot-widget-empty="">
          <SubviewState
            state="empty"
            title="Nothing needs your attention"
            description="Copilot watches cost, workflow, and staffing in the background."
          />
        </div>
      ) : (
        <ul className="glass divide-y divide-hairline" data-copilot-widget-list="">
          {topThree.map((insight) => (
            <CopilotInsightCard
              key={insight.id}
              insight={insight}
              variant="dashboard"
              onDismissFailed={setDismissError}
            />
          ))}
        </ul>
      )}
      <FormError error={dismissError} />
    </Plate>
  );
}
