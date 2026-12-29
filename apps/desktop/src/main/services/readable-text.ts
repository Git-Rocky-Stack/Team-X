/**
 * A person decides by what they read. What they decide about must not hold more than that, or lead
 * elsewhere than it seems.
 */

import { HIDDEN_CHARACTERS } from '@team-x/intelligence';

/**
 * An emoji of the standard list holds such characters itself, and what it looks like depends on
 * them. A flag that spells its country in them is left out: Windows shows a black flag for it.
 */
const EMOJI = '[\\p{RGI_Emoji}--\\p{RGI_Emoji_Tag_Sequence}]';

/** The Arabic and Persian letters that join the next one, and those that join only the one before. */
const JOINS_NEXT =
  '\\u0620\\u0626\\u0628\\u062A-\\u062E\\u0633-\\u063F\\u0641-\\u0647\\u0649\\u064A\\u066E\\u066F\\u0678-\\u0687\\u069A-\\u06BF\\u06C1\\u06C2\\u06CC\\u06CE\\u06D0\\u06D1\\u06FA-\\u06FC\\u06FF';
const JOINS_LAST =
  '\\u0622-\\u0625\\u0627\\u0629\\u062F-\\u0632\\u0648\\u0671-\\u0673\\u0675-\\u0677\\u0688-\\u0699\\u06C0\\u06C3-\\u06CB\\u06CD\\u06CF\\u06D2\\u06D3\\u06D5\\u06EE\\u06EF';
const VOWEL_SIGNS = '[\\u064B-\\u0655\\u0670]*';

/** Persian parts two letters that would join, as in most plurals. Elsewhere nobody sees the sign for it. */
const PARTING = `(?<=[${JOINS_NEXT}]${VOWEL_SIGNS})\\u200C(?=[${JOINS_NEXT}${JOINS_LAST}])`;

/** The first group is what everybody sees. The rest is hidden. */
const SEEN_OR_HIDDEN = new RegExp(`(${EMOJI}|${PARTING})|[${HIDDEN_CHARACTERS}]`, 'gv');

export const withoutHidden = (text: string) => text.replace(SEEN_OR_HIDDEN, '$1');

/** Whether it holds characters that nobody sees, or that turn the letters around. */
export const hasHidden = (text: string) => withoutHidden(text) !== text;

/** The same text, with a code in place of each such character. */
export const withHiddenShown = (text: string) =>
  text.replace(
    SEEN_OR_HIDDEN,
    (character, seen?: string) => seen ?? `\\u{${character.codePointAt(0)?.toString(16)}}`,
  );

/**
 * Whether a permission is called what it opens. Signs and pictures do not count when a permission is
 * compared, so "!shell" and "shell" are one, and only letters, digits and plain gaps are left. The
 * vowel signs of Hindi or Thai are no letters of their own: they stand behind one.
 */
export const isPlainPermission = (name: string) =>
  /^(?:\*|[\p{L}\p{Nd}](?:[\p{L}\p{Nd} ._:-]|(?<=[\p{L}\p{M}\p{Nd}])[\p{Mn}\p{Mc}])*)$/u.test(
    name.normalize('NFC'),
  );

/** `C:/Projects/Alpha/../..` reads like a project and is the whole drive. */
export const leadsOut = (folder: string) =>
  folder.split(/[\\/]/).some((name) => /^\.\.[. ]*$/.test(name));
