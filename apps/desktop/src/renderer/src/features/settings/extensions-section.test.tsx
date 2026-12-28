import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const currentDirname = dirname(fileURLToPath(import.meta.url));
const SETTINGS_VIEW_PATH = join(currentDirname, 'settings-view.tsx');
const SETTINGS_HOOKS_PATH = join(currentDirname, '..', '..', 'hooks', 'use-settings.ts');
const EXTENSIONS_HOOKS_PATH = join(currentDirname, '..', '..', 'hooks', 'use-extensions.ts');

const settingsViewSrc = readFileSync(SETTINGS_VIEW_PATH, 'utf8');
const settingsHooksSrc = readFileSync(SETTINGS_HOOKS_PATH, 'utf8');
const extensionsHooksSrc = readFileSync(EXTENSIONS_HOOKS_PATH, 'utf8');

describe('Extensions settings wiring', () => {
  it('mounts the section inside SettingsView', () => {
    expect(settingsViewSrc).toContain(
      "import { ExtensionsSection } from './extensions-section.js';",
    );
    expect(settingsViewSrc).toContain('<ExtensionsSection />');
  });

  it('keeps typed hooks for the stable authority surface', () => {
    expect(settingsHooksSrc).toContain('SettingsSetExtensionsRequest');
    expect(settingsHooksSrc).toContain("queryKey: ['settings', 'extensions']");
    expect(settingsHooksSrc).toContain('ipc.settings.getExtensions()');
    expect(settingsHooksSrc).toContain('ipc.settings.setExtensions(req)');
    expect(extensionsHooksSrc).toContain(
      'export function useInstalledExtensions(companyId: string | null)',
    );
    expect(extensionsHooksSrc).toContain('export function useAuthorityRequests(');
    expect(extensionsHooksSrc).toContain(
      'export function useAuthorityGrants(companyId: string | null, employeeId?: string | null)',
    );
    expect(extensionsHooksSrc).toContain(
      'export function useReviewAuthorityRequest(companyId: string | null)',
    );
    expect(extensionsHooksSrc).toContain(
      'export function useDeleteAuthorityGrant(companyId: string | null)',
    );
    expect(extensionsHooksSrc).toContain("queryKey: ['mcp', companyId]");
  });

  it('does not mount the removed marketplace or simplified permission components', () => {
    const sources = readdirSync(currentDirname)
      .filter((file) => file.endsWith('.tsx') && !file.includes('.test.'))
      .map((file) => readFileSync(join(currentDirname, file), 'utf8'));
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) {
      expect(source).not.toMatch(
        /SkillsMarketplace|McpMarketplace|SimplifiedPermissions|InstallCustomSkillDialog|InstallCustomMcpDialog/,
      );
    }
  });

  it('keeps the retired marketplace helper modules deleted', () => {
    // The sandbox-safety sweep that used to live here guarded
    // `data/permission-presets.ts`, `data/built-in-mcp-templates.ts` and
    // `lib/renderer-environment.ts`. All three were reachable only from the
    // unmounted marketplace / simplified-permission components asserted
    // above, so they were deleted with them. Pin their absence rather than
    // re-testing files that no longer ship.
    const rendererRoot = join(currentDirname, '..', '..');
    for (const relative of [
      join('data', 'permission-presets.ts'),
      join('data', 'built-in-mcp-templates.ts'),
      join('data', 'built-in-skills.ts'),
      join('lib', 'renderer-environment.ts'),
    ]) {
      expect(existsSync(join(rendererRoot, relative))).toBe(false);
    }
  });
});
