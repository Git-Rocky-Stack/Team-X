import type {
  CompanyImportPreview,
  CompanyPackageImportPlanAction,
  CompanyPackageSwitchedOffItem,
} from '@team-x/shared-types';

import { AUTH_MODE_LABELS } from '../autonomy/access-labels.js';
import { runtimeKindLabel } from '../autonomy/runtime-labels.js';

import { SettingRow, SettingRows } from './setting-row.js';

import { DetailFacts, Lamp, type LampTone } from '@/components/console/index.js';
import { NONE, formatDateTime, humanize, plural } from '@/lib/format.js';

const ACTIONS: Record<CompanyPackageImportPlanAction, { label: string; tone: LampTone }> = {
  create: { label: 'New', tone: 'go' },
  rename: { label: 'Renamed', tone: 'hold' },
  replace: { label: 'Needs you', tone: 'hold' },
  skip: { label: 'Left out', tone: 'off' },
};

const SWITCHED_OFF: Record<CompanyPackageSwitchedOffItem['kind'], string> = {
  runtime: 'Runtime',
  routine: 'Routine',
  skill: 'Skill',
  mcp: 'MCP server',
};

const listed = (values: readonly string[]) => values.map(humanize).join(', ') || NONE;

/** What a package holds and what importing it would do, before anything is written. */
export function PackagePreview({ preview }: { preview: CompanyImportPreview }) {
  const {
    manifest,
    plan,
    warnings,
    switchedOff = [],
    runtimeTemplateNotes = [],
    runtimeProfileKinds = [],
  } = preview;
  const source = preview.source ?? plan?.source;
  const notes = [...warnings, ...runtimeTemplateNotes];

  return (
    <div className="space-y-4" data-portability-manifest-preview="">
      <DetailFacts
        facts={[
          { label: 'Package', value: manifest.mode === 'template' ? 'Template' : 'Workspace' },
          { label: 'Exported', value: formatDateTime(manifest.exportedAt) },
          { label: 'Made by', value: `Team-X ${manifest.sourceAppVersion}` },
          ...(source
            ? [{ label: 'Read from', value: source.packagePath ?? source.resolvedRef }]
            : []),
          { label: 'Contains', value: listed(manifest.sections) },
          {
            label: 'Runtimes',
            value: preview.runtimeProfileCount
              ? `${preview.runtimeProfileCount}: ${runtimeProfileKinds.map(runtimeKindLabel).join(', ')}`
              : NONE,
          },
          { label: 'Works with', value: listed(manifest.compatibility) },
          { label: 'Operators', value: AUTH_MODE_LABELS[manifest.sharingMode] },
          { label: 'Removed for safety', value: plural(manifest.redactions.length, 'secret') },
        ]}
      />
      {notes.length > 0 ? (
        <ul className="space-y-1 text-body-sm text-hold">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      {plan ? (
        <SettingRows data-portability-import-plan="">
          {plan.items.map((item) => (
            <SettingRow key={item.id} label={item.label} hint={item.detail}>
              <Lamp {...ACTIONS[item.action]} />
            </SettingRow>
          ))}
        </SettingRows>
      ) : null}
      {switchedOff.length > 0 ? (
        <section aria-label="Off until you turn it on" className="space-y-3">
          <h3 className="text-body-strong">Off until you turn it on</h3>
          <SettingRows>
            {switchedOff.map(({ id, kind, name, detail }) => (
              <SettingRow key={id} label={name} hint={`${SWITCHED_OFF[kind]}. ${detail}`}>
                <Lamp label="Off" tone="off" />
              </SettingRow>
            ))}
          </SettingRows>
        </section>
      ) : null}
    </div>
  );
}
