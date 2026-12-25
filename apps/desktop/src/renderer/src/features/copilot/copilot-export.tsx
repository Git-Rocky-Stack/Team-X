import {
  COPILOT_EXPORT_FORMATS,
  COPILOT_EXPORT_SCOPES,
  type CopilotExportRequest,
  type CopilotExportScope,
} from '@team-x/shared-types';
import { useState } from 'react';

import { CopilotPadBank } from './copilot-pad-bank.js';

import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useCopilotExport } from '@/hooks/use-copilot.js';
import { plural } from '@/lib/format.js';

const SCOPE_LABEL: Record<CopilotExportScope, string> = {
  company: 'This workspace',
  all: 'All workspaces',
};

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

interface CopilotExportProps {
  companyId: string | null;
  /** The drawer's filters: a file holds what the list shows. */
  filters: Pick<CopilotExportRequest, 'category' | 'severity'>;
}

/** Writes the listed insights to a file. */
export function CopilotExport({ companyId, filters }: CopilotExportProps) {
  const [scope, setScope] = useState<CopilotExportScope>('company');
  const { mutate, data, error, isPending } = useCopilotExport();
  const blocked = isPending || (scope === 'company' && !companyId);

  return (
    <div className="space-y-2" data-copilot-export-controls="">
      <div className="flex items-end gap-4">
        <CopilotPadBank
          label="Export"
          hook="data-copilot-export-scope"
          options={COPILOT_EXPORT_SCOPES}
          optionLabel={(option) => SCOPE_LABEL[option]}
          value={scope}
          onChange={setScope}
          className="flex-1"
        />
        <div className="flex gap-1">
          {COPILOT_EXPORT_FORMATS.map((format) => (
            <Button
              key={format}
              size="xs"
              variant="outline"
              disabled={blocked}
              data-copilot-export-format={format}
              onClick={() =>
                mutate({
                  format,
                  scope,
                  ...(scope === 'company' && companyId ? { companyId } : {}),
                  ...filters,
                })
              }
            >
              Save {format}
            </Button>
          ))}
        </div>
      </div>
      {data && !error ? (
        <output
          className="block text-caption text-muted-foreground"
          data-copilot-export-status=""
          title={data.filePath}
        >
          Exported {plural(data.rowCount, 'insight')} to {fileName(data.filePath)}.
          {data.truncated ? ' The list was longer than one file holds, so it is cut short.' : ''}
        </output>
      ) : null}
      <FormError error={error} />
    </div>
  );
}
