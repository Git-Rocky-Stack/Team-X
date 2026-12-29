import { type ReactNode, useState } from 'react';

import { parseNumber, useTypedValue } from './use-typed-value.js';

import { Glass } from '@/components/console/index.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { Switch } from '@/components/ui/switch.js';

/** A run of settings, one under the other, with a hairline between them. */
export function SettingRows({ children, ...props }: { children: ReactNode }) {
  return (
    <div className="divide-y divide-hairline" {...props}>
      {children}
    </div>
  );
}

interface SettingRowProps {
  label: ReactNode;
  /** The control this row names. Leave out when the row holds several. */
  htmlFor?: string;
  /** One plain sentence: what the setting does, and its limits. */
  hint?: ReactNode;
  /** For `aria-describedby` of a control that has to be read out together with the hint. */
  hintId?: string;
  children: ReactNode;
}

/** One setting on the plate: its name on the left, its control on the right. */
export function SettingRow({ label, htmlFor, hint, hintId, children, ...props }: SettingRowProps) {
  return (
    <div className="flex items-center justify-between gap-6 py-3 first:pt-0 last:pb-0" {...props}>
      <div className="min-w-0">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-body-strong">
            {label}
          </label>
        ) : (
          <p className="text-body-strong">{label}</p>
        )}
        {hint ? (
          <div id={hintId} className="max-w-[64ch] break-words text-caption text-muted-foreground">
            {hint}
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

interface ControlProps<T> {
  id: string;
  label: string;
  hint?: ReactNode;
  value: T;
  disabled?: boolean;
  onSave: (next: T) => void;
}

export function SwitchSetting({ id, label, hint, value, disabled, onSave }: ControlProps<boolean>) {
  return (
    <SettingRow label={label} htmlFor={id} hint={hint}>
      <Switch id={id} checked={value} disabled={disabled} onCheckedChange={onSave} />
    </SettingRow>
  );
}

interface NumberSettingProps extends ControlProps<number> {
  min: number;
  max: number;
  step?: number;
  decimals?: number;
}

/** A number typed into an amber display. Anything past a limit saves as the limit. */
export function NumberSetting({
  id,
  label,
  hint,
  value,
  disabled,
  onSave,
  min,
  max,
  step = 1,
  decimals = 0,
}: NumberSettingProps) {
  const field = useTypedValue({
    saved: value,
    format: String,
    parse: (text) => parseNumber(text, { min, max, decimals }),
    onSave,
  });
  return (
    <SettingRow label={label} htmlFor={id} hint={hint}>
      <Input
        id={id}
        type="number"
        inputMode={decimals > 0 ? 'decimal' : 'numeric'}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        className="w-28 text-right tabular-nums"
        {...field}
      />
    </SettingRow>
  );
}

interface TextSettingProps extends ControlProps<string> {
  placeholder?: string;
  /** Saved in place of an empty field. */
  emptyValue: string;
}

export function TextSetting({
  id,
  label,
  hint,
  value,
  disabled,
  onSave,
  placeholder,
  emptyValue,
}: TextSettingProps) {
  const field = useTypedValue({
    saved: value,
    format: String,
    parse: (text) => text.trim() || emptyValue,
    onSave,
  });
  return (
    <SettingRow label={label} htmlFor={id} hint={hint}>
      <Input
        id={id}
        placeholder={placeholder}
        disabled={disabled}
        spellCheck={false}
        className="w-60"
        {...field}
      />
    </SettingRow>
  );
}

interface SelectSettingProps<T extends string> extends ControlProps<T> {
  options: readonly { value: T; label: string }[];
}

export function SelectSetting<T extends string>({
  id,
  label,
  hint,
  value,
  disabled,
  onSave,
  options,
}: SelectSettingProps<T>) {
  return (
    <SettingRow label={label} htmlFor={id} hint={hint}>
      <NativeSelect
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onSave(event.target.value as T)}
        className="w-60"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
    </SettingRow>
  );
}

interface FaderProps {
  id: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  disabled?: boolean;
  onSave: (next: number) => void;
}

/** A fader and its reading. It saves when you let go, not at every step on the way. */
export function Fader({ id, value, min, max, step, format, disabled, onSave }: FaderProps) {
  const [moving, setMoving] = useState<number | null>(null);
  const shown = moving ?? value;

  function release() {
    setMoving(null);
    if (moving !== null && moving !== value) onSave(moving);
  }

  return (
    <>
      <span className="flex w-40">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={shown}
          disabled={disabled}
          onChange={(event) => setMoving(Number(event.target.value))}
          onPointerUp={release}
          onKeyUp={release}
          onBlur={release}
          aria-valuetext={format(shown)}
          className="brand-range"
        />
      </span>
      <Glass tone="amber" className="w-16 py-1 text-center text-code-sm tabular-nums">
        {format(shown)}
      </Glass>
    </>
  );
}

export function SliderSetting({
  label,
  hint,
  ...fader
}: FaderProps & Pick<ControlProps<number>, 'label' | 'hint'>) {
  return (
    <SettingRow label={label} htmlFor={fader.id} hint={hint}>
      <Fader {...fader} />
    </SettingRow>
  );
}
