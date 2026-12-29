import { notesAsText } from './release-notes.js';
import { SettingRow, SettingRows } from './setting-row.js';

import { Lamp, Plate } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useCheckForUpdate, useInstallUpdate } from '@/hooks/use-updater.js';
import { formatDate } from '@/lib/format.js';

/** Team-X never looks for updates by itself: only this button asks. */
export function UpdaterSection() {
  const checkUpdate = useCheckForUpdate();
  const installUpdate = useInstallUpdate();
  const result = checkUpdate.data;
  const byHand = result?.byHand;
  const restarting = installUpdate.data?.initiated === true;
  const checkError =
    checkUpdate.error ??
    (result?.status === 'error' ? (result.error ?? 'The check did not finish.') : null);
  const installError =
    installUpdate.error ??
    (installUpdate.data && !restarting
      ? (installUpdate.data.error ?? 'The update was not installed.')
      : null);

  return (
    <Plate title="Updates" bodyClassName="space-y-3">
      <SettingRows>
        <SettingRow
          label="Check for a new version"
          hint="Team-X only looks when you press this button."
        >
          {result?.status === 'not-available' ? <Lamp label="Up to date" tone="go" /> : null}
          <Button
            size="xs"
            variant="outline"
            onClick={() => checkUpdate.mutate()}
            disabled={checkUpdate.isPending || installUpdate.isPending || restarting}
          >
            {checkUpdate.isPending ? 'Checking…' : 'Check for updates'}
          </Button>
        </SettingRow>
        {result?.status === 'available' ? (
          <SettingRow
            label={`Version ${result.version} is available`}
            hint={[
              result.releaseDate && `Released ${formatDate(result.releaseDate)}.`,
              byHand?.steps,
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {byHand ? (
              <Button size="xs" onClick={() => window.open(byHand.page, '_blank', 'noopener')}>
                Open the download page
              </Button>
            ) : (
              <Button
                size="xs"
                onClick={() => installUpdate.mutate()}
                disabled={installUpdate.isPending || restarting}
              >
                {restarting
                  ? 'Restarting…'
                  : installUpdate.isPending
                    ? 'Installing…'
                    : 'Install and restart'}
              </Button>
            )}
          </SettingRow>
        ) : null}
      </SettingRows>
      {result?.status === 'available' && result.releaseNotes ? (
        <p className="tray max-h-48 overflow-y-auto whitespace-pre-line px-4 py-3 text-body-sm">
          {notesAsText(result.releaseNotes)}
        </p>
      ) : null}
      <FormError error={checkError ?? installError} />
    </Plate>
  );
}
