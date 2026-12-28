import { sortByNewestFirst } from '../commands-view-helpers.js';

import { DashboardPanel, PanelLink } from './panel.js';

import { Glass } from '@/components/console/index.js';
import { intentLabel } from '@/features/command/intent-labels.js';
import { useCommandHistory } from '@/hooks/use-command.js';
import { formatRelative } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

const MAX_COMMANDS = 5;

export function RecentCommandsPanel({ companyId }: { companyId: string }) {
  const historyQuery = useCommandHistory(companyId, MAX_COMMANDS);
  const setDashboardSubview = useAppStore((state) => state.setDashboardSubview);
  const commands = sortByNewestFirst(historyQuery.data ?? []).slice(0, MAX_COMMANDS);

  return (
    <DashboardPanel
      id="recent-commands"
      title="Recent commands"
      action={
        <PanelLink
          label="Full log"
          ariaLabel="Open the full command log"
          onClick={() => setDashboardSubview('commands')}
        />
      }
      query={historyQuery}
      empty={
        commands.length === 0
          ? { title: 'No commands yet', description: 'Press Ctrl K to run the first one.' }
          : null
      }
    >
      <Glass className="overflow-hidden">
        <ul>
          {commands.map((entry) => (
            <li key={entry.id} className="display-row border-b border-hairline last:border-b-0">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-sm">{entry.text}</span>
                <span className="block truncate text-caption text-muted-foreground">
                  {intentLabel(entry.intent)}, {formatRelative(entry.executedAt).toLowerCase()}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Glass>
    </DashboardPanel>
  );
}
