import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const currentDirname = dirname(fileURLToPath(import.meta.url));
const APP_PATH = join(currentDirname, '..', '..', 'App.tsx');
const STORE_PATH = join(currentDirname, '..', '..', 'store', 'app-store.ts');
const SIDENAV_PATH = join(currentDirname, '..', '..', 'app', 'sidenav.tsx');
const SETTINGS_VIEW_PATH = join(
  currentDirname,
  '..',
  '..',
  'features',
  'settings',
  'settings-view.tsx',
);
const GUIDE_CONTENT_PATH = join(currentDirname, 'guide-content.ts');
const GUIDE_HOOK_PATH = join(currentDirname, 'use-user-guide.ts');

const appSrc = readFileSync(APP_PATH, 'utf8');
const storeSrc = readFileSync(STORE_PATH, 'utf8');
const sidenavSrc = readFileSync(SIDENAV_PATH, 'utf8');
const settingsViewSrc = readFileSync(SETTINGS_VIEW_PATH, 'utf8');
// Checklist tasks live in guide-tasks.ts so the sidenav badge can load them
// without the section copy; the pins read the guide's content as one.
const guideContentSrc = [GUIDE_CONTENT_PATH, join(currentDirname, 'guide-tasks.ts')]
  .map((path) => readFileSync(path, 'utf8'))
  .join('\n');
const guideHookSrc = readFileSync(GUIDE_HOOK_PATH, 'utf8');

describe('User Guide shell wiring', () => {
  it('adds a dedicated user-guide top-level view plus guide utility actions in the store', () => {
    expect(storeSrc).toContain("| 'user-guide'");
    expect(storeSrc).toContain(
      "export type SettingsSectionFocus =\n  | 'providers'\n  | 'extensions'\n  | 'memory'\n  | 'portability'\n  | 'enhanced-ai';",
    );
    expect(storeSrc).toContain('hireDialogRequestNonce');
    expect(storeSrc).toContain("autonomySubview: 'access'");
    expect(storeSrc).toContain('openSettingsSection: (section: SettingsSectionFocus) => void;');
    expect(storeSrc).toContain('setAutonomySubview: (subview: AutonomySubview) => void;');
    expect(storeSrc).toContain('requestHireDialog: () => void;');
  });

  it('routes the new view through App and auto-opens it for undismissed workspaces', () => {
    expect(appSrc).toContain("import('./features/user-guide/user-guide-view.js')");
    expect(appSrc).toContain("setActiveView('user-guide');");
    expect(appSrc).toContain("case 'user-guide':");
    expect(appSrc).toContain('<UserGuideView company={activeCompany} employees={employees} />');
    expect(appSrc).toContain('activeCompany.settings?.userGuide?.welcomeDismissedAt');
  });

  it('adds the guide entry near the bottom of the left rail with a progress affordance', () => {
    expect(sidenavSrc).toContain('data-user-guide-nav=""');
    expect(sidenavSrc).toContain('User Guide');
    expect(sidenavSrc).toContain("setActiveView('user-guide')");
    expect(sidenavSrc).toContain('guideSummary.coreRemaining');
  });

  it('supports guide-driven settings section focus', () => {
    expect(settingsViewSrc).toContain('data-settings-section="extensions"');
    expect(settingsViewSrc).toContain('data-settings-section="portability"');
    expect(settingsViewSrc).toContain('data-settings-section="memory"');
    expect(settingsViewSrc).toContain('data-settings-section="providers"');
    expect(settingsViewSrc).toContain('document.querySelector<HTMLElement>(');
    expect(settingsViewSrc).toContain("scrollIntoView({ behavior: 'smooth', block: 'start' })");
  });

  it('adds autonomy guide actions with subview deep links through the shared app store', () => {
    expect(guideContentSrc).toContain("id: 'open-settings-memory'");
    expect(guideContentSrc).toContain("id: 'open-settings-portability'");
    expect(guideContentSrc).toContain("id: 'open-autonomy-doctor'");
    expect(guideContentSrc).toContain("id: 'open-autonomy-benchmarks'");
    expect(guideContentSrc).toContain("id: 'open-autonomy-improvement'");
    expect(guideContentSrc).toContain("id: 'open-autonomy-access'");
    expect(guideContentSrc).toContain("id: 'open-autonomy-runtimes'");
    expect(guideContentSrc).toContain("id: 'open-autonomy-approvals'");
    expect(guideContentSrc).toContain("id: 'open-autonomy-artifacts'");
    expect(guideContentSrc).toContain("id: 'open-autonomy-memory'");
    expect(guideContentSrc).toContain("id: 'autonomy-control-plane'");
    expect(guideContentSrc).toContain("id: 'long-run-memory'");
    expect(guideContentSrc).toContain("id: 'portability-sharing'");
    expect(guideContentSrc).toContain("id: 'portability-reviewed'");
    expect(guideContentSrc).toContain("id: 'improvement-loop-reviewed'");
    // What a person has to know before relying on each of these.
    expect(guideContentSrc).toContain('An invite is recorded here but not sent');
    expect(guideContentSrc).toContain('Run Doctor, fix what it lists under');
    expect(guideContentSrc).toContain('Scans recent failures and stalled tickets');
    expect(guideContentSrc).toContain('Right-click a misspelled word for suggestions');
    expect(guideContentSrc).toContain('Someone you remove from People stays off the ticket until');
    expect(guideContentSrc).not.toContain('unless they have already written there');
    expect(guideHookSrc).toContain("if (action.view === 'autonomy' && action.autonomySubview) {");
    expect(guideHookSrc).toContain('setAutonomySubview(action.autonomySubview);');
  });
});
