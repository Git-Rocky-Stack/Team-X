import type { Company } from '@team-x/shared-types';

import { SettingRow, SettingRows } from './setting-row.js';

import { Plate } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useArchivedCompanies, useRestoreCompany } from '@/hooks/use-companies.js';

/** The only place an archived workspace can be reached from. */
export function ArchivedWorkspacesSection() {
  const { data: archived = [] } = useArchivedCompanies();
  if (archived.length === 0) return null;

  return (
    <Plate title="Archived workspaces" bodyClassName="space-y-4">
      <p className="max-w-[72ch] text-body-sm text-muted-foreground">
        Restoring one puts it back on the workspace list and starts its routines again.
      </p>
      <SettingRows>
        {archived.map((company) => (
          <ArchivedRow key={company.id} company={company} />
        ))}
      </SettingRows>
    </Plate>
  );
}

function ArchivedRow({ company }: { company: Company }) {
  const restore = useRestoreCompany();
  return (
    <SettingRow
      label={company.name}
      hint={restore.error ? <FormError error={restore.error} /> : undefined}
      data-archived-workspace=""
    >
      <Button
        size="xs"
        variant="outline"
        onClick={() => restore.mutate(company.id)}
        disabled={restore.isPending}
        aria-label={`Restore ${company.name}`}
      >
        {restore.isPending ? 'Restoring…' : 'Restore'}
      </Button>
    </SettingRow>
  );
}
