/**
 * Role packs spell a level `senior_management` where the app writes
 * `senior-management`, and the hire handler copies the pack's spelling. The
 * level here is read from a shipped role file.
 *
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Employee } from '@team-x/shared-types';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FloorView } from './dashboard/floor-view.js';

import { installBridge, renderView } from '@/test/harness';

const currentDirname = dirname(fileURLToPath(import.meta.url));
// apps/desktop/src/renderer/src/features -> repo root is up 6 directories.
const VP_ROLE_PATH = resolve(
  currentDirname,
  '../../../../../..',
  'role-packs/strategia-official/roles/senior-mgmt/vp-engineering.md',
);

/** Read one scalar frontmatter field out of the shipped role file. */
function frontmatterField(field: string): string {
  const frontmatter = readFileSync(VP_ROLE_PATH, 'utf8').split(/^---$/m)[1] ?? '';
  const value = frontmatter.match(new RegExp(`^${field}:\\s*(.+?)\\s*$`, 'm'))?.[1];
  if (!value) throw new Error(`vp-engineering.md has no frontmatter field "${field}"`);
  return value;
}

/** The employee the renderer receives after hiring the shipped VP of Engineering role. */
function hiredVp(): Employee {
  const level = frontmatterField('level');
  // Guard: if the role file ever changes spelling, the cases below stop proving anything.
  expect(level).toBe('senior_management');
  return {
    id: 'emp-vp',
    companyId: 'co-1',
    rolePackId: 'strategia-official',
    roleId: frontmatterField('id'),
    roleMdSha: 'a'.repeat(64),
    level,
    name: 'Dana Okafor',
    title: frontmatterField('name'),
    status: 'idle',
    createdAt: 1_700_000_000_000,
  };
}

describe('a hired Senior Management employee', () => {
  it('sits with senior management on the floor, not with the unrecognized levels', () => {
    installBridge();
    renderView(<FloorView employees={[hiredVp()]} />);
    expect(screen.getByRole('heading', { name: 'Senior management' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Other' })).toBeNull();
  });
});
