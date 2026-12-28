import type { Company } from '@team-x/shared-types';

import { SettingRow, SettingRows } from './setting-row.js';

import { Plate } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import {
  useExportCompanyTemplate,
  useExportWorkspacePackage,
} from '@/hooks/use-company-portability.js';

export function ExportPlate({ company }: { company: Company | null }) {
  const exportWorkspace = useExportWorkspacePackage(company?.id ?? null);
  const exportTemplate = useExportCompanyTemplate(company?.id ?? null);
  const name = company?.name ?? 'the workspace';

  return (
    <Plate title="Export" bodyClassName="space-y-3">
      <SettingRows>
        <SettingRow
          label="Whole workspace"
          hint={
            exportWorkspace.data
              ? `Saved to ${exportWorkspace.data.packagePath}`
              : `The setup, goals, projects and tickets of ${name}. Not its conversations, comments, meetings, files, schedule or secrets.`
          }
        >
          <Button
            size="xs"
            variant="outline"
            disabled={!company || exportWorkspace.isPending}
            onClick={() => exportWorkspace.mutate()}
          >
            {exportWorkspace.isPending ? 'Exporting…' : 'Export workspace'}
          </Button>
        </SettingRow>
        <SettingRow
          label="Template"
          hint={
            exportTemplate.data
              ? `Saved to ${exportTemplate.data.packagePath}`
              : `How ${name} is set up, without its goals, projects and tickets.`
          }
        >
          <Button
            size="xs"
            variant="outline"
            disabled={!company || exportTemplate.isPending}
            onClick={() => exportTemplate.mutate()}
          >
            {exportTemplate.isPending ? 'Saving…' : 'Save as template'}
          </Button>
        </SettingRow>
      </SettingRows>
      <FormError error={exportWorkspace.error ?? exportTemplate.error} />
    </Plate>
  );
}
