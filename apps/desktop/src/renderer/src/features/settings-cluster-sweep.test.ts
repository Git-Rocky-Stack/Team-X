/**
 * Design guards for everything in features/settings, read from the source.
 * What the sections do is covered by the rendered tests beside them; these
 * catch what a render cannot show: retired styling and stray characters.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const featuresDir = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(featuresDir, rel), 'utf8');

const settingsFiles = readdirSync(join(featuresDir, 'settings')).filter(
  (file) => /\.tsx?$/.test(file) && !file.includes('.test.') && !file.startsWith('test-kit'),
);
const files = [
  ...settingsFiles.map((file) => `settings/${file}`),
  'proactive/proactive-controls.tsx',
];

/** The source without comments, so prose about the past cannot trip a guard. */
const code = (rel: string) =>
  readSrc(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1');

describe('the settings folder', () => {
  it('is being read', () => {
    expect(settingsFiles.length).toBeGreaterThan(30);
    expect(settingsFiles).toContain('settings-view.tsx');
  });

  it.each(files)('%s is free of the retired composition families', (file) => {
    const src = readSrc(file);
    expect(src).not.toMatch(/amoled-menu-surface|brand-selected/);
    expect(src).not.toMatch(/from '@\/components\/ui\/(card|skeleton)/);
    expect(src).not.toMatch(/\b(bg|text|border)-(surface|brand|input|muted\/|background\/)/);
    expect(src).not.toMatch(/\bborder-destructive|\b(bg-black|border-white)\/10/);
    expect(src).not.toMatch(/#[0-9a-fA-F]{6,8}\b/);
    expect(src).not.toMatch(/\b(text|bg|border)-(red|green|amber|emerald|blue)-[0-9]/);
    expect(src).not.toMatch(/permissionBadgeClass|selectClass/);
    // Switches come from the shared component, which brings its own role.
    expect(src).not.toContain('role="switch"');
  });

  it.each(files)('%s takes type, depth and motion from the design system', (file) => {
    const src = code(file);
    expect(src).not.toMatch(/\bfont-(medium|semibold|bold)\b/);
    expect(src).not.toMatch(/\btext-(xs|sm|base|lg|xl|\[\d)/);
    expect(src).not.toMatch(/\bshadow-|\banimate-pulse\b/);
  });

  it.each(files)('%s has no dashes, dots, arrows, icons or emoji on screen', (file) => {
    expect(code(file)).not.toMatch(
      /[\u2013\u2014\u00b7\u2022\u2190-\u21ff\u2500-\u27bf]|\p{Extended_Pictographic}/u,
    );
    expect(code(file)).not.toMatch(/lucide-react|<svg/);
  });
});

describe('settings another view or a person’s habits rely on', () => {
  it('gives each section a target that can be scrolled to', () => {
    const src = readSrc('settings/settings-view.tsx');
    for (const section of [
      'providers',
      'enhanced-ai',
      'memory',
      'private-operator',
      'extensions',
      'portability',
      'paperclip',
    ]) {
      expect(src).toContain(`data-settings-section="${section}"`);
    }
  });

  it('keeps the unused grant dialog and the old provider card deleted', () => {
    expect(existsSync(join(featuresDir, 'settings/grant-authority-dialog.tsx'))).toBe(false);
    expect(existsSync(join(featuresDir, 'settings/provider-card.tsx'))).toBe(false);
  });

  it('keeps the amoled-menu-surface recipe out of globals.css', () => {
    expect(readSrc('../styles/globals.css')).not.toContain('.amoled-menu-surface');
  });

  // No provider adapter takes a temperature or token cap, and no reachable
  // path reads the planning or streaming switches.
  it('stores no Enhanced AI setting that nothing applies', () => {
    expect(readSrc('settings/enhanced-ai-section.tsx')).not.toMatch(
      /ai-llm-max-tokens|ai-llm-temperature|llmMaxTokens|llmTemperature|ai-planning-threshold|planningEnabled|streamingEnabled/,
    );
  });
});
