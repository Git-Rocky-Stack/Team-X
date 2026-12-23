import type { AdvancedParams } from '@team-x/shared-types';

export type TuningKey =
  | 'nCtx'
  | 'nGpuLayers'
  | 'nBatch'
  | 'nThreads'
  | 'topK'
  | 'temperature'
  | 'topP'
  | 'repeatPenalty';

interface TuningField {
  key: TuningKey;
  label: string;
  /** What auto-tune does when the field is blank. */
  hint?: string;
  integer: boolean;
}

export const TUNING_FIELDS: readonly TuningField[] = [
  {
    key: 'nCtx',
    label: 'Context length',
    hint: 'From the model file and free VRAM',
    integer: true,
  },
  { key: 'nGpuLayers', label: 'GPU layers', hint: 'As many as VRAM allows', integer: true },
  { key: 'nThreads', label: 'CPU threads', hint: 'Physical cores minus two', integer: true },
  { key: 'nBatch', label: 'Batch size', integer: true },
  { key: 'temperature', label: 'Temperature', integer: false },
  { key: 'topP', label: 'Top P', integer: false },
  { key: 'topK', label: 'Top K', integer: true },
  { key: 'repeatPenalty', label: 'Repeat penalty', integer: false },
];

export type TuningDraft = Partial<Record<TuningKey, string>>;

/** Saved tuning as the form shows it: blank wherever auto-tune decides. */
export function tuningText(saved: AdvancedParams | null | undefined): Record<TuningKey, string> {
  return Object.fromEntries(
    TUNING_FIELDS.map(({ key }) => [key, saved?.[key]?.toString() ?? '']),
  ) as Record<TuningKey, string>;
}

/** One field as typed: blank is null, which means auto-tune decides, never zero. */
export function parseTuningValue(text: string, integer: boolean): number | null | 'invalid' {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  return (integer ? /^-?\d+$/ : /^-?\d*\.?\d+$/).test(trimmed) ? Number(trimmed) : 'invalid';
}

/** The whole form as the runtime wants it, and which fields do not read as numbers. */
export function parseTuning(draft: TuningDraft): {
  params: Pick<AdvancedParams, TuningKey>;
  invalid: ReadonlySet<TuningKey>;
} {
  const params = {} as Pick<AdvancedParams, TuningKey>;
  const invalid = new Set<TuningKey>();
  for (const { key, integer } of TUNING_FIELDS) {
    const value = parseTuningValue(draft[key] ?? '', integer);
    if (value === 'invalid') invalid.add(key);
    params[key] = value === 'invalid' ? null : value;
  }
  return { params, invalid };
}
