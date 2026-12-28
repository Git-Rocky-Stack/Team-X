import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import { useInstallGithubSkill, useInstallLocalSkill } from '@/hooks/use-extensions.js';
import { errorMessage } from '@/lib/errors.js';
import { ipc } from '@/lib/ipc.js';

interface InstallSkillDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
}

type SkillSource = 'local' | 'url';

const SOURCES: { value: SkillSource; label: string }[] = [
  { value: 'local', label: 'A folder' },
  { value: 'url', label: 'A web address' },
];

const LAST_FOLDER_KEY = 'teamx.lastLocalSkillPath';

/** What the installer reports, and what it means to the person who pressed Install. */
const INSTALL_ERRORS: readonly [cause: string, message: string][] = [
  ['local skill folder not found', 'That folder does not exist.'],
  ['local skill path must be a directory', 'That path is a file. Choose the folder it is in.'],
  ['missing teamx-skill.json', 'There is no teamx-skill.json or team-x-skill.json there.'],
  ['missing team-x-skill.json', 'There is no teamx-skill.json or team-x-skill.json there.'],
  ['missing referenced file', 'The skill refers to a file that is missing from the folder.'],
  ['must stay within the skill root', 'The skill refers to a file outside its own folder.'],
  ['GitHub repository not found', 'That GitHub repository does not exist or is private.'],
  ['GitHub skill file not found', 'The skill refers to a file that is missing from GitHub.'],
  ['public skill URL must use https', 'The address must start with https.'],
  ['public skill URL is missing', 'There is no teamx-skill.json or team-x-skill.json there.'],
  ['public skill file not found', 'The skill refers to a file that could not be downloaded.'],
];

function installError(error: unknown): string | null {
  if (!error) return null;
  const message = errorMessage(error);
  const cause = message.toLowerCase();
  return INSTALL_ERRORS.find(([text]) => cause.includes(text.toLowerCase()))?.[1] ?? message;
}

/** The last folder is a convenience: storage that refuses is no reason to stop. */
function readLastFolder(): string {
  try {
    return window.localStorage.getItem(LAST_FOLDER_KEY) ?? '';
  } catch {
    return '';
  }
}

function rememberFolder(folderPath: string): void {
  try {
    window.localStorage.setItem(LAST_FOLDER_KEY, folderPath);
  } catch {
    // Same as above.
  }
}

export function InstallSkillDialog({ open, onOpenChange, companyId }: InstallSkillDialogProps) {
  const installLocal = useInstallLocalSkill(companyId);
  const installUrl = useInstallGithubSkill(companyId);
  const [source, setSource] = useState<SkillSource>('local');
  const [folderPath, setFolderPath] = useState(readLastFolder);
  const [sourceUrl, setSourceUrl] = useState('');
  const chooseFolder = useMutation({
    mutationFn: () => ipc.system.selectDirectory({ title: 'Select a skill folder' }),
    onSuccess: ({ canceled, folderPath: chosen }) => {
      if (canceled || !chosen) return;
      setFolderPath(chosen);
      rememberFolder(chosen);
    },
  });
  const local = source === 'local';

  function handleOpenChange(next: boolean) {
    if (!next) {
      setSource('local');
      setFolderPath(readLastFolder());
      setSourceUrl('');
      installLocal.reset();
      installUrl.reset();
      chooseFolder.reset();
    }
    onOpenChange(next);
  }

  function handleSubmit() {
    if (local) {
      const chosen = folderPath.trim();
      installLocal.mutate(
        { companyId, folderPath: chosen },
        {
          onSuccess: () => {
            rememberFolder(chosen);
            handleOpenChange(false);
          },
        },
      );
    } else {
      installUrl.mutate(
        { companyId, sourceUrl: sourceUrl.trim() },
        { onSuccess: () => handleOpenChange(false) },
      );
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={handleOpenChange}
      title="Install skill"
      description="Copies a skill into this workspace. It must contain a teamx-skill.json file."
      submitLabel="Install skill"
      pendingLabel="Installing…"
      pending={installLocal.isPending || installUrl.isPending}
      canSubmit={(local ? folderPath : sourceUrl).trim().length > 0}
      onSubmit={handleSubmit}
      error={installError(local ? (installLocal.error ?? chooseFolder.error) : installUrl.error)}
    >
      <RadioPads label="Install from" options={SOURCES} value={source} onChange={setSource} />
      {local ? (
        <Field label="Folder" htmlFor="skill-folder-path">
          <div className="flex items-center gap-2">
            <Input
              id="skill-folder-path"
              value={folderPath}
              onChange={(event) => setFolderPath(event.target.value)}
              placeholder="C:\Skills\release-notes"
              spellCheck={false}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => chooseFolder.mutate()}
              disabled={chooseFolder.isPending}
            >
              Browse
            </Button>
          </div>
        </Field>
      ) : (
        <Field
          label="Address"
          htmlFor="skill-source-url"
          hint="A public GitHub repository, folder or file, or a direct link to teamx-skill.json."
        >
          <Input
            id="skill-source-url"
            value={sourceUrl}
            onChange={(event) => setSourceUrl(event.target.value)}
            placeholder="https://github.com/acme/skills/tree/main/ops-briefing"
            spellCheck={false}
          />
        </Field>
      )}
    </FormDialog>
  );
}
