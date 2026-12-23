/**
 * Preview surfaces stay labelled and honest (audit 2026-10-07 P2-3).
 *
 * The cloud workspace link, operator invites and cloud identities model a
 * hosted service that does not exist yet. These pins keep the preview badge
 * on the panels that own them, keep a reserved link from lighting green, and
 * keep wording that claimed hosted delivery or mirroring from returning.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { LINK_STATES } from './autonomy/access-labels.js';

const here = dirname(fileURLToPath(import.meta.url));

function sources(folder: string): Array<{ file: string; src: string }> {
  return readdirSync(join(here, folder))
    .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))
    .map((file) => ({ file, src: readFileSync(join(here, folder, file), 'utf8') }));
}

const surfaces = [...sources('autonomy'), ...sources('settings')];

describe('preview surfaces', () => {
  it('badge the panels that show the cloud link and the invites', () => {
    const badges = surfaces
      .flatMap(({ file, src }) =>
        [...src.matchAll(/<MaturityBadge feature="(\w+)"/g)].map((match) => `${file} ${match[1]}`),
      )
      .sort();

    expect(badges).toEqual([
      'cloud-link-panel.tsx cloudWorkspaceLink',
      'invites-panel.tsx operatorInvites',
    ]);
  });

  it('never light reserved ids as a working link', () => {
    expect(LINK_STATES.linked.tone).not.toBe('go');
  });

  it('drop the claims of hosted delivery, mirroring and readiness', () => {
    for (const { file, src } of surfaces) {
      expect(src, file).not.toMatch(
        /queue hosted invites automatically|Hosted membership mirrored from|ready for hosted identity and event mirror|ready for the first hosted auth\/sync/,
      );
    }
  });
});
