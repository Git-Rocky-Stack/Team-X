/**
 * A person decides by what they read. What they decide about must not hold more than that, or lead
 * elsewhere than it seems.
 */

import { HIDDEN_CHARACTERS } from '@team-x/intelligence';

const HIDDEN = new RegExp(`[${HIDDEN_CHARACTERS}]`, 'gu');

/** Whether it holds characters that nobody sees, or that turn the letters around. */
export const hasHidden = (text: string) => text.search(HIDDEN) >= 0;

export const withoutHidden = (text: string) => text.replace(HIDDEN, '');

/** The same text, with a code in place of each such character. */
export const withHiddenShown = (text: string) =>
  text.replace(HIDDEN, (character) => `\\u{${character.codePointAt(0)?.toString(16)}}`);

/** `C:/Projects/Alpha/../..` reads like a project and is the whole drive. */
export const leadsOut = (folder: string) =>
  folder.split(/[\\/]/).some((name) => /^\.\.[. ]*$/.test(name));
