import { describe, expect, it } from 'vitest';

import { parseCompanySettings, parseRecord, parseStringArray } from './json-columns.js';

const DAMAGED = [null, undefined, '', '{', 'null', '7', '"text"'];

describe('JSON columns', () => {
  it('reads what was stored', () => {
    expect(parseRecord('{"a":1}')).toEqual({ a: 1 });
    expect(parseStringArray('["a","b"]')).toEqual(['a', 'b']);
    expect(parseCompanySettings('{"mission":"Ship"}')).toEqual({ mission: 'Ship' });
  });

  it.each(DAMAGED)('reads %j as nothing', (raw) => {
    expect(parseRecord(raw)).toBeNull();
    expect(parseStringArray(raw)).toEqual([]);
    expect(parseCompanySettings(raw)).toEqual({});
  });

  it('does not take a list for an object, or an object for a list', () => {
    expect(parseRecord('["a"]')).toBeNull();
    expect(parseStringArray('{"a":1}')).toEqual([]);
  });

  it('leaves out list items that are not text', () => {
    expect(parseStringArray('["a",1,null,{"b":2},"c"]')).toEqual(['a', 'c']);
  });
});
