import type { PaperclipImportBridgePreview } from '@team-x/shared-types';

import { SettingRow, SettingRows } from './setting-row.js';

import { Lamp, Plate, Readout, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import {
  usePaperclipImportPreview,
  useSavePaperclipPackage,
  useSelectPaperclipFolder,
} from '@/hooks/use-paperclip-import.js';
import { errorMessage } from '@/lib/errors.js';
import { useAppStore } from '@/store/app-store.js';

/**
 * Turns a Paperclip export into a Team-X package, then hands the file to the
 * import above, which owns names, secrets and conflicts. What will be lost is
 * listed as plainly as what will be created.
 */
export function PaperclipImportSection() {
  const selectFolder = useSelectPaperclipFolder();
  const previewExport = usePaperclipImportPreview();
  const savePackage = useSavePaperclipPackage();
  const stagePortabilityImport = useAppStore((state) => state.stagePortabilityImport);
  const folderPath = previewExport.variables;
  const preview = previewExport.data;
  const savedPath = savePackage.data?.packagePath;
  const busy = selectFolder.isPending || previewExport.isPending || savePackage.isPending;

  function handleChoose() {
    selectFolder.mutate(undefined, {
      onSuccess: (chosen) => {
        if (chosen === null) return;
        // The package saved from the last folder must not be offered for this one.
        savePackage.reset();
        previewExport.mutate(chosen);
      },
    });
  }

  return (
    <Plate title="Import from Paperclip" bodyClassName="space-y-4">
      <SettingRow
        label="Paperclip export"
        hint={folderPath ?? 'No export selected. Choose the folder Paperclip wrote.'}
      >
        <Button size="xs" variant="outline" onClick={handleChoose} disabled={busy}>
          {previewExport.isPending ? 'Reading export…' : 'Choose export folder'}
        </Button>
      </SettingRow>
      <FormError error={selectFolder.error} />

      {previewExport.isPending ? (
        <SubviewState state="loading" title="Reading the export folder" />
      ) : previewExport.isError ? (
        <SubviewState
          state="error"
          title="That folder could not be read as a Paperclip export"
          description={errorMessage(previewExport.error)}
          testId="paperclip-error"
        />
      ) : preview && folderPath ? (
        <>
          <PreviewResult preview={preview} />
          <SettingRow
            label={savedPath ? 'Package saved' : 'Nothing has been written yet'}
            hint={savedPath ?? 'Save the result as a Team-X package, then import that.'}
          >
            <Button
              size="xs"
              variant="outline"
              onClick={() => savePackage.mutate(folderPath)}
              disabled={busy}
            >
              {savePackage.isPending ? 'Saving…' : 'Save as package'}
            </Button>
            {savedPath ? (
              <Button size="xs" variant="outline" onClick={() => stagePortabilityImport(savedPath)}>
                Review and import
              </Button>
            ) : null}
          </SettingRow>
          <FormError error={savePackage.error} />
        </>
      ) : null}
    </Plate>
  );
}

function PreviewResult({ preview }: { preview: PaperclipImportBridgePreview }) {
  const { counts, warnings, unsupportedAdapters, missingSecretRefs } = preview;
  return (
    <>
      <div className="flex flex-wrap gap-x-8 gap-y-4" data-paperclip-counts="">
        <Readout label="Agents" value={String(counts.agents)} />
        <Readout label="Runtimes" value={String(counts.runtimeProfiles)} />
        <Readout label="Tickets" value={String(counts.tickets)} />
        <Readout label="Skills" value={String(counts.skills)} />
        <Readout
          label="Not converted"
          value={String(counts.unsupportedAdapters)}
          tone={counts.unsupportedAdapters > 0 ? 'hold' : undefined}
        />
        <Readout
          label="Missing secrets"
          value={String(counts.missingSecrets)}
          tone={counts.missingSecrets > 0 ? 'hold' : undefined}
        />
      </div>
      {warnings.length > 0 ? (
        <ul className="space-y-1 text-body-sm text-hold" data-paperclip-warnings="">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
      {unsupportedAdapters.length + missingSecretRefs.length > 0 ? (
        <SettingRows>
          {unsupportedAdapters.map((adapter) => (
            <SettingRow key={adapter.id} label={adapter.name} hint={adapter.reason}>
              <Lamp label="Not converted" tone="hold" />
            </SettingRow>
          ))}
          {missingSecretRefs.map((ref) => (
            <SettingRow
              key={ref.id}
              label={ref.label}
              hint={
                ref.bindable ? 'Asked for during the import.' : 'Enter it again after the import.'
              }
            >
              <Lamp label="Secret missing" tone="hold" />
            </SettingRow>
          ))}
        </SettingRows>
      ) : null}
    </>
  );
}
