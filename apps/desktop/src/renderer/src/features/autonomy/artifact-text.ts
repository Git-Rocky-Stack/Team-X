import type { ArtifactRecord, ArtifactSourceKind, RuntimeProfileKind } from '@team-x/shared-types';
import { RUNTIME_PROFILE_KINDS } from '@team-x/shared-types';

import { runtimeKindLabel } from './runtime-labels.js';

import type { DetailFact } from '@/components/console/index.js';
import { formatBytes, humanize } from '@/lib/format.js';

/** Where an output came from, in filter order. */
export const ARTIFACT_SOURCES: readonly {
  value: ArtifactSourceKind;
  label: string;
  filterLabel: string;
}[] = [
  { value: 'routine-run', label: 'Routine', filterLabel: 'Routines' },
  { value: 'runtime-execution', label: 'Runtime output', filterLabel: 'Runtimes' },
  { value: 'approval-decision', label: 'Decision', filterLabel: 'Decisions' },
  { value: 'vault-file', label: 'File', filterLabel: 'Files' },
];

export function artifactSourceLabel(kind: ArtifactSourceKind): string {
  return ARTIFACT_SOURCES.find((source) => source.value === kind)?.label ?? humanize(kind);
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

const DECIDED_SUBJECTS: Record<string, string> = {
  'budget-policy': 'Budget request',
  extension: 'Authority request',
};

/** Decisions on budgets and extensions were titled with raw ids when they were recorded. */
export function artifactTitle({ sourceKind, title, preview }: ArtifactRecord): string {
  if (sourceKind !== 'approval-decision') return title;
  const subject = DECIDED_SUBJECTS[text(preview?.subjectRefKind)];
  const decision = text(preview?.decision);
  return subject && decision ? `${subject} ${decision}` : title;
}

/** The longest text there is: runtime outputs keep a cut summary and the whole reply apart. */
export function artifactBody({ sourceKind, summary, preview }: ArtifactRecord): string {
  if (sourceKind === 'runtime-execution') return text(preview?.outputText) || text(summary);
  if (sourceKind === 'approval-decision') return text(preview?.rationale);
  // Routine and file summaries only repeat ids and sizes that the facts spell out.
  return '';
}

const FACT_LABELS: Record<string, string> = {
  adapterKind: 'Runtime',
  mimeType: 'Type',
  sha256: 'SHA-256',
  sizeBytes: 'Size',
};
/** Shown elsewhere in the panel. */
const TOLD_ELSEWHERE = new Set(['outputText', 'rationale', 'originalName', 'subjectRefKind']);
const isRuntimeKind = (value: unknown): value is RuntimeProfileKind =>
  RUNTIME_PROFILE_KINDS.some((kind) => kind === value);

function factValue(key: string, value: string | number | boolean): string {
  if (key === 'sizeBytes' && typeof value === 'number') return formatBytes(value);
  if (key === 'adapterKind' && isRuntimeKind(value)) return runtimeKindLabel(value);
  if (key === 'decision') return humanize(String(value));
  return typeof value === 'number' ? value.toLocaleString() : String(value);
}

/** What was recorded about an output. Ids are left out: the names they stand for are shown instead. */
export function previewFacts(record: Record<string, unknown> | null): DetailFact[] {
  return Object.entries(record ?? {}).flatMap(([key, value]) => {
    if (TOLD_ELSEWHERE.has(key) || /Ids?$/.test(key)) return [];
    if (value === null || value === undefined || value === '') return [];
    if (typeof value === 'object') {
      return Array.isArray(value) ? [] : previewFacts(value as Record<string, unknown>);
    }
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      return [];
    }
    return [{ label: FACT_LABELS[key] ?? humanize(key), value: factValue(key, value) }];
  });
}
