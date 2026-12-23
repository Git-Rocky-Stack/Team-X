import { useMemo, useState } from 'react';

import { CompanySettings } from './company-settings.js';
import { CreateCompanyDialog } from './create-company-dialog.js';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { useCompanies, useCompanyEventSync } from '@/hooks/use-companies.js';
import { cn } from '@/lib/utils.js';
import { useAppStore } from '@/store/app-store.js';

/**
 * Which company the whole window is about. Mounted once in the top bar, because
 * it also owns the company event subscription: unmounting it would leave the
 * list stale after another process writes.
 */
export function WorkspaceSwitcher() {
  useCompanyEventSync();

  const { data: companies = [], isLoading, isError, refetch } = useCompanies();
  const activeCompanyId = useAppStore((s) => s.companyId);
  const setCompanyId = useAppStore((s) => s.setCompanyId);
  const [createOpen, setCreateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const activeCompany = useMemo(
    () => companies.find((c) => c.id === activeCompanyId) ?? null,
    [companies, activeCompanyId],
  );

  const triggerLabel = isLoading
    ? null
    : isError
      ? 'Workspace unavailable'
      : (activeCompany?.name ?? 'Select workspace');

  const triggerAriaLabel = isError
    ? 'Workspace switcher. Workspaces failed to load'
    : `Workspace switcher${activeCompany ? `. Active: ${activeCompany.name}` : ''}`;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={isLoading}
          aria-label={triggerAriaLabel}
          data-workspace-switcher-trigger=""
          className={cn(
            'field flex h-10 w-56 shrink-0 items-stretch overflow-hidden text-left',
            isLoading && 'cursor-wait',
          )}
        >
          <span
            className={cn(
              'min-w-0 flex-1 self-center truncate px-3 text-body-sm',
              isError && 'text-fault',
            )}
          >
            {triggerLabel ?? <Skeleton className="h-3 w-24" />}
          </span>
          <span aria-hidden="true" className="field-key">
            Set
          </span>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="start" className="w-72" data-workspace-switcher-content="">
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          <DropdownMenuSeparator />

          {isError ? (
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault();
                refetch();
              }}
              className="text-fault"
              data-workspace-switcher-state="error"
            >
              Retry loading workspaces
            </DropdownMenuItem>
          ) : companies.length === 0 ? (
            <DropdownMenuItem disabled data-workspace-switcher-state="empty">
              No workspaces yet
            </DropdownMenuItem>
          ) : (
            companies.map((company) => {
              const isActive = company.id === activeCompanyId;
              return (
                <DropdownMenuItem
                  key={company.id}
                  onSelect={() => setCompanyId(company.id)}
                  aria-current={isActive ? 'true' : undefined}
                  data-workspace-switcher-item={company.id}
                  className={isActive ? 'display-row-active glow' : undefined}
                >
                  <span className="flex-1 truncate">{company.name}</span>
                </DropdownMenuItem>
              );
            })
          )}

          <DropdownMenuSeparator />

          <DropdownMenuItem
            onSelect={() => setCreateOpen(true)}
            data-workspace-switcher-action="create-company"
          >
            Create workspace
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => setSettingsOpen(true)}
            disabled={!activeCompany || isError}
            data-workspace-switcher-action="company-settings"
          >
            Workspace settings
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <CreateCompanyDialog open={createOpen} onOpenChange={setCreateOpen} />
      <CompanySettings open={settingsOpen} onOpenChange={setSettingsOpen} company={activeCompany} />
    </>
  );
}
