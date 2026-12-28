import { describe, expect, it } from 'vitest';

import { hasHidden, isPlainPermission, withHiddenShown, withoutHidden } from './readable-text.js';

const ZWNJ = '\u200C';
const ZWJ = '\u200D';
const PICTURE_SIGN = '\uFE0F';

describe('hidden characters', () => {
  it.each([
    ['a letter with an accent', 'Caf\u00E9'],
    ['a picture with the sign it needs', `\u2699${PICTURE_SIGN} Tools`],
    ['a picture made of two', `\u{1F469}${ZWJ}\u{1F4BB} Dev`],
    ['a picture made of two, one with a sign', `\u2764${PICTURE_SIGN}${ZWJ}\u{1F525}`],
    ['a picture with a colour of skin', '\u{1F44D}\u{1F3FD} Good'],
    ['a digit on a key', `1${PICTURE_SIGN}\u20E3 First`],
    ['a Persian plural', `\u06A9\u062A\u0627\u0628${ZWNJ}\u0647\u0627`],
    ['a Persian verb', `\u0645\u06CC${ZWNJ}\u062E\u0648\u0627\u0647\u0645`],
    [
      'a Persian word before a letter that joins only backwards',
      `\u0646\u0627\u0645\u0647${ZWNJ}\u0631\u0633\u0627\u0646`,
    ],
    ['a Persian word with a vowel sign', `\u062E\u0627\u0646\u0647\u0654${ZWNJ}\u0645\u0627`],
    ['an Arabic word with vowel signs', '\u0633\u064E\u0644\u0627\u0645'],
  ])('has none: %s', (_name, text) => {
    expect(hasHidden(text)).toBe(false);
    expect(withoutHidden(text)).toBe(text);
    expect(withHiddenShown(text)).toBe(text);
  });

  it.each([
    ['a zero-width space', 'Files\u200B', 'Files'],
    ['a turn of the letters', '\u202EseliF', 'seliF'],
    [
      'a turn of the letters in Persian',
      '\u06A9\u062A\u202E\u0627\u0628',
      '\u06A9\u062A\u0627\u0628',
    ],
    ['a mark of direction', '\u0633\u0644\u0627\u0645\u200F', '\u0633\u0644\u0627\u0645'],
    [
      'a mark of direction that Arabic has',
      '\u061C\u0633\u0644\u0627\u0645',
      '\u0633\u0644\u0627\u0645',
    ],
    ['a soft hyphen', 'Fi\u00ADles', 'Files'],
    ['a line break', 'Fi\nles', 'Files'],
    ['a line separator', 'Fi\u2028les', 'Files'],
    ['a paragraph separator', 'Fi\u2029les', 'Files'],
    ['an empty Braille letter', 'Fi\u2800les', 'Files'],
    ['the sign of a picture behind a letter', `Files${PICTURE_SIGN}`, 'Files'],
    ['a second sign of a picture', `\u2699${PICTURE_SIGN}${PICTURE_SIGN}`, `\u2699${PICTURE_SIGN}`],
    ['a joiner between Latin letters', `Fi${ZWJ}les`, 'Files'],
    [
      'a joiner between two pictures that make none',
      `\u{1F527}${ZWJ}\u{1F5C2}`,
      '\u{1F527}\u{1F5C2}',
    ],
    ['a joiner behind a picture', `\u{1F527}${ZWJ} Tools`, '\u{1F527} Tools'],
    ['a parting between Latin letters', `Fi${ZWNJ}les`, 'Files'],
    [
      'a parting where the letter joins nothing',
      `\u06A9\u0627\u0631${ZWNJ}\u0647\u0627`,
      '\u06A9\u0627\u0631\u0647\u0627',
    ],
    ['a parting at the end', `\u06A9\u062A\u0627\u0628${ZWNJ}`, '\u06A9\u062A\u0627\u0628'],
    ['a joiner between Persian letters', `\u0645\u06CC${ZWJ}\u062E`, '\u0645\u06CC\u062E'],
    ['two partings', `\u0645\u06CC${ZWNJ}${ZWNJ}\u062E`, '\u0645\u06CC\u062E'],
    [
      'letters in a flag',
      '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}',
      '\u{1F3F4}',
    ],
  ])('has some: %s', (_name, text, clean) => {
    expect(hasHidden(text)).toBe(true);
    expect(withoutHidden(text)).toBe(clean);
    expect(hasHidden(clean)).toBe(false);
    expect(withHiddenShown(text)).toMatch(/\\u\{[0-9a-f]+\}/);
    expect(hasHidden(withHiddenShown(text))).toBe(false);
  });

  it('shows the code of what it hides, and leaves the rest', () => {
    expect(withHiddenShown(`\u2699${PICTURE_SIGN} Fi\u202Eles`)).toBe(
      `\u2699${PICTURE_SIGN} Fi\\u{202e}les`,
    );
  });
});

describe('the name of a permission', () => {
  it.each([
    ['every permission', '*'],
    ['a capability', 'filesystem.read'],
    ['a server in Hindi, with vowel signs', '\u092B\u093C\u093E\u0907\u0932\u0947\u0902'],
    ['a server in Thai, with vowel signs', '\u0E44\u0E1F\u0E25\u0E4C'],
    ['a server in Tamil, with vowel signs', '\u0B95\u0BCB\u0BAA\u0BCD\u0BAA\u0BC1'],
    ['a server in Bengali, with vowel signs', '\u09AB\u09BE\u0987\u09B2 2'],
  ])('is plain: %s', (_, name) => {
    expect(isPlainPermission(name)).toBe(true);
  });

  it.each([
    ['a sign before it', '!shell'],
    ['a ring around the last letter', 'shell\u20E0'],
    ['an accent on nothing', '\u0301shell'],
    ['an accent on a space', 'my \u0301shell'],
    ['nothing at all', ''],
  ])('can be misread: %s', (_, name) => {
    expect(isPlainPermission(name)).toBe(false);
  });
});
