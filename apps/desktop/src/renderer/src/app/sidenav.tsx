import type { Employee } from '@team-x/shared-types';

import { Screws } from '@/components/console/index.js';
import {
  guideCompletionSummary,
  userGuidePreferencesFromCompanySettings,
} from '@/features/user-guide/guide-summary.js';
import { useCompanies } from '@/hooks/use-companies.js';
import {
  useAuthorityGrants,
  useAuthorityRequests,
  useInstalledExtensions,
} from '@/hooks/use-extensions.js';
import { useProviders } from '@/hooks/use-providers.js';
import { cn } from '@/lib/utils.js';
import { type ActiveView, useAppStore } from '@/store/app-store.js';

interface NavEntry {
  label: string;
  view: ActiveView;
}

/** Run the company, then inspect it, then configure the machine. */
const NAV_GROUPS: readonly (readonly NavEntry[])[] = [
  [
    { label: 'Dashboard', view: 'dashboard' },
    { label: 'Autonomy', view: 'autonomy' },
    { label: 'Org', view: 'org' },
    { label: 'Projects', view: 'projects' },
    { label: 'Tickets', view: 'tickets' },
    { label: 'Meetings', view: 'meetings' },
    { label: 'Chat', view: 'chat' },
  ],
  [
    { label: 'Files', view: 'files' },
    { label: 'Telemetry', view: 'telemetry' },
    { label: 'Audit', view: 'audit' },
  ],
  [
    { label: 'Models', view: 'models' },
    { label: 'Settings', view: 'settings' },
  ],
];

/** Core setup tasks still open in the User Guide, or null with no company. */
function useGuideTasksLeft(employees: Employee[]): number | null {
  const companyId = useAppStore((s) => s.companyId);
  const { data: companies = [] } = useCompanies();
  const providersQuery = useProviders();
  const extensionsQuery = useInstalledExtensions(companyId);
  const authorityQuery = useAuthorityGrants(companyId);
  const authorityRequestsQuery = useAuthorityRequests(companyId);

  const activeCompany = companies.find((company) => company.id === companyId);
  if (!activeCompany) return null;

  const guidePreferences = userGuidePreferencesFromCompanySettings(activeCompany.settings);
  const guideSummary = guideCompletionSummary(guidePreferences.selectedRole, guidePreferences, {
    hasEnabledProvider: (providersQuery.data ?? []).some((provider) => provider.enabled),
    hasEmployees: employees.length > 0,
    hasExtensions: (extensionsQuery.data ?? []).length > 0,
    hasAuthorityActivity:
      (authorityQuery.data ?? []).length > 0 || (authorityRequestsQuery.data ?? []).length > 0,
  });
  return guideSummary.coreRemaining;
}

function NavRow({
  label,
  active,
  onClick,
  ...props
}: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={cn(
        'display-row h-8 py-0 text-body-sm',
        active ? 'display-row-active glow' : 'text-muted-foreground hover:text-foreground',
      )}
      {...props}
    >
      {label}
    </button>
  );
}

/** Left rail: every destination by name, on one tall display. */
export function Sidenav({ employees }: { employees: Employee[] }) {
  const activeView = useAppStore((s) => s.activeView);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const guideTasksLeft = useGuideTasksLeft(employees);

  return (
    <nav
      aria-label="Views"
      className="plate flex w-44 shrink-0 flex-col px-2 py-8"
      data-nav-rail=""
    >
      <Screws />
      <div className="glass flex min-h-0 flex-1 flex-col overflow-y-auto py-2">
        {NAV_GROUPS.map((group, index) => (
          <div
            key={group[0]?.view}
            className={cn(index > 0 && 'mt-2 border-t border-hairline pt-2')}
          >
            {group.map(({ label, view }) => (
              <NavRow
                key={view}
                label={label}
                active={view === activeView}
                onClick={() => setActiveView(view)}
              />
            ))}
          </div>
        ))}

        <div className="mt-auto pt-4">
          {guideTasksLeft ? (
            <p className="px-4 pb-1 text-caption text-muted-foreground">
              Setup, {guideTasksLeft} left
            </p>
          ) : null}
          <NavRow
            label="User Guide"
            active={activeView === 'user-guide'}
            onClick={() => setActiveView('user-guide')}
            data-user-guide-nav=""
          />
        </div>
      </div>
    </nav>
  );
}
