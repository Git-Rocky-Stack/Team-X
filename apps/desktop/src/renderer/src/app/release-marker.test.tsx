/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StatusStrip } from './status-strip';

import { installBridge, renderView } from '@/test/harness';

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..', '..');
const RELEASE_VERSION = '3.6.0';
const VERSIONED = [
  '.',
  'apps/desktop',
  'packages/shared-types',
  'packages/role-schema',
  'packages/provider-router',
  'packages/intelligence',
  'packages/telemetry-core',
  'packages/local-gguf-runtime',
];

describe('release marker', () => {
  it('is on the status strip', () => {
    installBridge();
    renderView(<StatusStrip />);
    expect(screen.getByText(`Version ${RELEASE_VERSION}`)).toBeInTheDocument();
  });

  it.each(VERSIONED)('%s carries the release version', (workspace) => {
    const manifest = JSON.parse(readFileSync(join(REPO_ROOT, workspace, 'package.json'), 'utf8'));
    expect(manifest.version).toBe(RELEASE_VERSION);
  });
});
