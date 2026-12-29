import type { ExtensionSummary } from '@team-x/shared-types';
import { type ReactNode, useId, useState } from 'react';

import { InstallSkillDialog } from './install-skill-dialog.js';
import { SettingRow, SettingRows } from './setting-row.js';
import { Loaded } from './settings-plate.js';

import { Lamp, type LampTone, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { FormError } from '@/components/ui/form-error.js';
import { Switch } from '@/components/ui/switch.js';
import { useInstalledExtensions, useRemoveSkill, useToggleSkill } from '@/hooks/use-extensions.js';
import { errorMessage } from '@/lib/errors.js';

const SOURCE_LABELS: Record<string, string> = {
  local: 'From a folder',
  github: 'From GitHub',
  url: 'From a web address',
  marketplace: 'From the marketplace',
  template: 'From a template',
};

export function SkillsPlate({ companyId }: { companyId: string }) {
  const extensionsQuery = useInstalledExtensions(companyId);
  const toggleSkill = useToggleSkill(companyId);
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
                <SkillRow key={skill.id} skill={skill} toggle={toggleSkill} remove={removeSkill} />
              ))}
            </SettingRows>
          );
        }}
      </Loaded>
      {toggleSkill.isError ? (
        <FormError error={`Failed to update the skill. ${errorMessage(toggleSkill.error)}`} />
      ) : null}
      <FormError error={removeSkill.error} />
      <InstallSkillDialog open={installOpen} onOpenChange={setInstallOpen} companyId={companyId} />
    </Plate>
  );
}

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

function whatItAsksFor({ requestedCapabilities, requestedPaths }: ExtensionSummary): string {
  const tools = requestedCapabilities.map((name) => (name === '*' ? 'every capability' : name));
  const all = [...tools, ...requestedPaths];
  return all.length > 0 ? `Asks for ${LIST.format(all)}.` : 'Asks for no permissions.';
}

interface SkillRowProps {
  skill: ExtensionSummary;
  toggle: ReturnType<typeof useToggleSkill>;
  remove: ReturnType<typeof useRemoveSkill>;
}

function SkillRow({ skill, toggle, remove }: SkillRowProps) {
  const hintId = useId();
  const toggling = toggle.isPending && toggle.variables.extensionId === skill.id;
  // An imported skill comes without the text it would add.
  const hasFiles = typeof skill.manifest?.snapshotDir === 'string';
  const used = skill.enabled && skill.trustState === 'trusted';
  const on = toggling ? toggle.variables.enabled : used;
  const waits = !on && skill.trustState === 'pending-review';
  const description = skill.manifest?.description;

  let lamp: { label: string; tone: LampTone } = { label: 'Off', tone: 'off' };
  let hint: ReactNode = [
    SOURCE_LABELS[skill.sourceKind] ?? skill.sourceKind,
    skill.version && `version ${skill.version}`,
  ]
    .filter(Boolean)
    .join(', ');
  if (!hasFiles) {
    hint = 'Its files did not come with the import. Install it again.';
  } else if (on) {
    lamp = { label: 'On', tone: 'go' };
  } else if (waits) {
    lamp = { label: 'Needs review', tone: 'hold' };
    hint = (
      <>
        <p>{whatItAsksFor(skill)}</p>
        {typeof description === 'string' && description ? <p>{`"${description}"`}</p> : null}
      </>
    );
  }

  return (
    <SettingRow
      label={<span data-skill-name="">{skill.name}</span>}
      hint={hint}
      hintId={hintId}
      data-skill-row={skill.id}
    >
      <Lamp {...lamp} />
      {hasFiles ? (
        <Switch
          checked={on}
          aria-label={`Enable ${skill.name}`}
          aria-describedby={hintId}
          disabled={toggling || remove.isPending}
          onCheckedChange={(next) => toggle.mutate({ extensionId: skill.id, enabled: next })}
        />
      ) : null}
      <ConfirmButton
        label="Remove"
        confirmLabel="Remove skill"
        pendingLabel="Removing…"
        pending={remove.isPending && remove.variables === skill.id}
        onConfirm={() => remove.mutate(skill.id)}
      />
    </SettingRow>
  );
}
