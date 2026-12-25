import { describe, expect, it } from 'vitest';

import { TUNING_FIELDS, parseTuning, parseTuningValue } from './tuning-params.js';

describe('parseTuningValue', () => {
  it('reads a blank field as null, so auto-tune decides', () => {
    expect(parseTuningValue('  ', true)).toBeNull();
  });

  it('keeps zero as zero', () => {
    expect(parseTuningValue('0', true)).toBe(0);
  });

  it.each([
    ['8192', true, 8192],
    ['-1', true, -1],
    ['0.7', false, 0.7],
    ['.95', false, 0.95],
  ])('reads %s', (text, integer, value) => {
    expect(parseTuningValue(text, integer)).toBe(value);
  });

  it.each([
    ['lots', true],
    ['8k', true],
    ['1.5', true],
    ['1.2.3', false],
    ['1e3', false],
  ])('refuses %s', (text, integer) => {
    expect(parseTuningValue(text, integer)).toBe('invalid');
  });
});

describe('parseTuning', () => {
  it('sends every field, null where nothing was typed', () => {
    const { params, invalid } = parseTuning({ nCtx: '8192' });
    expect(Object.keys(params).sort()).toEqual(TUNING_FIELDS.map((field) => field.key).sort());
    expect(params).toMatchObject({ nCtx: 8192, nGpuLayers: null, temperature: null });
    expect(invalid.size).toBe(0);
  });

  it('names the fields that do not read as numbers', () => {
    const { invalid } = parseTuning({ nCtx: 'lots', topP: '0.9', topK: '4.5' });
    expect([...invalid]).toEqual(['nCtx', 'topK']);
  });
});
