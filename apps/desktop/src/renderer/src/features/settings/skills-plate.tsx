import { useState } from 'react';

import { InstallSkillDialog } from './install-skill-dialog.js';
import { SettingRow, SettingRows } from './setting-row.js';
import { Loaded } from './settings-plate.js';

import { Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useInstalledExtensions, useRemoveSkill } from '@/hooks/use-extensions.js';

const SOURCE_LABELS: Record<string, string> = {
  local: 'From a folder',
  github: 'From GitHub',
  url: 'From a web address',
  marketplace: 'From the marketplace',
  template: 'From a template',
};

export function SkillsPlate({ companyId }: { companyId: string }) {
  const extensionsQuery = useInstalledExtensions(companyId);
  const removeSkill = useRemoveSkill(companyId);
  const [installOpen, setInstallOpen] = useState(false);

  return (
    <Plate
      title="Skills"
      action={
        <Button
          size="xs"
          variant="outline"
          onClick={() => setInstallOpen(true)}
          data-extension-add-skill=""
        >
          Install skill
        </Button>
      }
      bodyClassName="space-y-3"
    >
      <Loaded query={extensionsQuery} what="skills">
        {(extensions) => {
          const skills = extensions.filter(
            (extension) => extension.kind === 'skill' && extension.companyId === companyId,
          );
          if (skills.length === 0) {
            return (
              <SubviewState
                state="empty"
                title="No skills installed"
                description="A skill teaches employees one way of working."
              />
            );
          }
          return (
            <SettingRows>
              {skills.map((skill) => (
                <SettingRow
                  key={skill.id}
                  label={<span data-skill-name="">{skill.name}</span>}
                  hint={[
                    SOURCE_LABELS[skill.sourceKind] ?? skill.sourceKind,
                    skill.version && `version ${skill.version}`,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  data-skill-row={skill.id}
                >
                  <ConfirmButton
                    label="Remove"
                    confirmLabel="Remove skill"
                    pendingLabel="Removing…"
                    pending={removeSkill.isPending && removeSkill.variables === skill.id}
                    onConfirm={() => removeSkill.mutate(skill.id)}
                  />
                </SettingRow>
              ))}
            </SettingRows>
          );
        }}
      </Loaded>
      <FormError error={removeSkill.error} />
      <InstallSkillDialog open={installOpen} onOpenChange={setInstallOpen} companyId={companyId} />
    </Plate>
  );
}
