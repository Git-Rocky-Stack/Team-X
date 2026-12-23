/**
 * Rules for the Models screens that no single render proves.
 *
 *   1. **Nothing here blinks.** Blinking means a person is needed, and every
 *      fault on these screens is already settled.
 *   2. **Honest nulls.** Every figure the local-GGUF contract can leave out
 *      (memory a probe could not read, an unparsed size, a Hub file with no
 *      declared size, a benchmark with no memory reading) has words for it, so
 *      an absent measurement never turns into a zero.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const modelsDir = join(dirname(fileURLToPath(import.meta.url)), 'models');
const readSrc = (file: string) => readFileSync(join(modelsDir, file), 'utf8');

const SOURCES = readdirSync(modelsDir).filter(
  (file) => /\.tsx?$/.test(file) && !file.includes('.test.'),
);

describe('models cluster: materials', () => {
  it.each(SOURCES)('%s carries no retired composition family', (file) => {
    const src = readSrc(file);
    expect(src).not.toContain('mission-shell');
    expect(src).not.toMatch(/Mission[A-Z]/);
    expect(src).not.toContain('border-white/');
    expect(src).not.toContain('bg-black');
    expect(src).not.toContain('brand-selected');
    expect(src).not.toContain('amoled-menu-surface');
    expect(src).not.toMatch(/nav-tile|\bcap-armed\b/);
  });

  it.each([
    'library-panel.tsx',
    'discover-panel.tsx',
    'endpoints-panel.tsx',
    'runtime-panel.tsx',
    'loaded-models.tsx',
    'watched-folders.tsx',
    'downloads.tsx',
  ])('%s sits on a plate and has a state for no data', (file) => {
    const src = readSrc(file);
    expect(src).toContain('<Plate');
    expect(src).toContain('<SubviewState');
  });

  it('live figures are readouts', () => {
    expect(readSrc('runtime-panel.tsx')).toContain('<Readout');
  });
});

describe('models cluster: lamps', () => {
  it.each(SOURCES)('%s never blinks: every fault here is settled', (file) => {
    const src = readSrc(file);
    expect(src).not.toContain('animate-lamp-blink');
    expect(src).not.toMatch(/<Lamp[^>]*\b(alert|blink)\b/);
  });

  it.each(SOURCES)('%s says what is wrong in words, not launch codes', (file) => {
    expect(readSrc(file)).not.toMatch(/NO-GO|STBY/);
  });
});

describe('models cluster: absent figures have words', () => {
  it('memory no probe could read is null, and null reads as Unknown', () => {
    expect(readSrc('gpu-devices.ts')).toMatch(/vramMb > 0 \? device\.vramMb : null/);
    expect(readSrc('runtime-panel.tsx')).toMatch(/vramMb === null \? 'Unknown'/);
  });

  it('an unparsed GGUF reads as Unknown', () => {
    expect(readSrc('model-row.tsx')).toContain("return 'Unknown'");
    expect(readSrc('model-detail.tsx')).toContain("?? 'Unknown'");
  });

  it('sizes go through the formatter that has a word for missing', () => {
    for (const file of ['model-row.tsx', 'model-detail.tsx', 'repo-detail.tsx']) {
      expect(readSrc(file)).toContain('formatBytes(');
    }
  });

  it('a benchmark with no memory reading says so', () => {
    expect(readSrc('model-benchmarks.tsx')).toContain('Not measured');
  });

  it('a download with no known total shows no percentage', () => {
    expect(readSrc('downloads.tsx')).toMatch(/bytesTotal > 0 \?/);
  });
});

describe('models cluster: selector contract', () => {
  it.each([
    ['library-panel.tsx', 'data-models-panel="library"'],
    ['discover-panel.tsx', 'data-models-panel="discover"'],
    ['endpoints-panel.tsx', 'data-models-panel="endpoints"'],
    ['runtime-panel.tsx', 'data-models-panel="runtime"'],
    ['model-row.tsx', 'data-model-row='],
    ['watched-folders.tsx', 'data-folder-row='],
    ['endpoints-panel.tsx', 'data-endpoint-row='],
    ['downloads.tsx', 'data-download-row='],
    ['repo-detail.tsx', 'data-sibling-row='],
  ])('%s carries %s', (file, selector) => {
    expect(readSrc(file)).toContain(selector);
  });
});

describe('models cluster: destructive actions take a second press', () => {
  it.each(['model-row.tsx', 'watched-folders.tsx', 'endpoints-panel.tsx'])(
    '%s removes through ConfirmButton',
    (file) => {
      expect(readSrc(file)).toMatch(/<ConfirmButton[\s\S]*?onConfirm=\{\(\) => remove\.mutate/);
    },
  );
});
