import { describe, expect, it } from 'vitest';

import { detectBoundaries } from './chunk-boundaries.js';

const positions = (text: string, type: string) =>
  detectBoundaries(text, 'markdown')
    .filter((boundary) => boundary.type === type)
    .map((boundary) => boundary.position);

describe('detectBoundaries', () => {
  it('puts a list boundary at the marker, after blank lines and indentation', () => {
    const text = 'Intro\n\n\n  - one\n\t* two\n3. three';
    expect(positions(text, 'list')).toEqual(
      ['- one', '* two', '3. three'].map((s) => text.indexOf(s)),
    );
  });

  it('finds an item that follows an empty one', () => {
    expect(positions('-\n- b', 'list')).toEqual([0, 2]);
  });

  it('puts a sentence boundary where the next sentence starts', () => {
    const text = 'Really?! Yes. "Quoted." no';
    expect(positions(text, 'sentence')).toEqual([text.indexOf('Yes'), text.indexOf('"Quoted')]);
  });

  // An imported document can hold a run like this. The time must not grow with its square.
  it.each([
    ['blank lines', '\n'],
    ['full stops', '.'],
    ['spaces', ' '],
    ['hash marks', '#'],
  ])('reads 300,000 %s without stalling', (_, character) => {
    const started = performance.now();
    detectBoundaries(`${character.repeat(300_000)}x`, 'markdown');
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
