/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { NumberSetting, TextSetting } from './setting-row.js';
import { parseNumber } from './use-typed-value.js';

describe('parseNumber', () => {
  it('holds a number to its limits and precision', () => {
    expect(parseNumber('40', { min: 1, max: 32 })).toBe(32);
    expect(parseNumber('0', { min: 1, max: 32 })).toBe(1);
    expect(parseNumber('4.6', { min: 1, max: 32 })).toBe(5);
    expect(parseNumber('0.66', { min: 0, max: 1, decimals: 1 })).toBe(0.7);
  });

  it('reads an empty or meaningless text as no number, not as zero', () => {
    expect(parseNumber('', { min: 0, max: 32 })).toBeNull();
    expect(parseNumber('  ', { min: 0, max: 32 })).toBeNull();
    expect(parseNumber('many', { min: 0, max: 32 })).toBeNull();
  });
});

function renderNumber(onSave = vi.fn()) {
  render(<NumberSetting id="n" label="Steps" value={8} min={1} max={32} onSave={onSave} />);
  return { onSave, field: screen.getByLabelText('Steps') };
}

describe('a typed setting', () => {
  // Valid values used to be written into the draft as they were typed, so on
  // blur the draft matched itself and nothing was ever sent.
  it('saves a valid number when the field is left', async () => {
    const user = userEvent.setup();
    const { onSave, field } = renderNumber();
    await user.clear(field);
    await user.type(field, '9');
    expect(onSave).not.toHaveBeenCalled();
    await user.tab();
    expect(onSave).toHaveBeenCalledExactlyOnceWith(9);
  });

  it('saves on Enter, and not a second time on leaving', async () => {
    const user = userEvent.setup();
    const { onSave, field } = renderNumber();
    await user.clear(field);
    await user.type(field, '9{Enter}');
    await user.tab();
    expect(onSave).toHaveBeenCalledExactlyOnceWith(9);
  });

  it('saves the limit in place of a number past it', async () => {
    const user = userEvent.setup();
    const { onSave, field } = renderNumber();
    await user.clear(field);
    await user.type(field, '99{Enter}');
    expect(onSave).toHaveBeenCalledExactlyOnceWith(32);
  });

  it('goes back to the saved number when the field is left empty', async () => {
    const user = userEvent.setup();
    const { onSave, field } = renderNumber();
    await user.clear(field);
    await user.tab();
    expect(onSave).not.toHaveBeenCalled();
    expect(field).toHaveValue(8);
  });

  it('saves nothing when the value has not changed', async () => {
    const user = userEvent.setup();
    const { onSave, field } = renderNumber();
    await user.clear(field);
    await user.type(field, '8');
    await user.tab();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves the stand-in for an emptied text field', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<TextSetting id="t" label="Model" value="gpt" emptyValue="auto" onSave={onSave} />);
    await user.clear(screen.getByLabelText('Model'));
    await user.tab();
    expect(onSave).toHaveBeenCalledExactlyOnceWith('auto');
  });
});
