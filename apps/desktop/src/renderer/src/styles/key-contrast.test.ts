/** @vitest-environment jsdom */
/**
 * The blue and the red key have white text on a colour. These tests work out how
 * well it reads, from the rules in globals.css: jsdom draws nothing, so axe
 * cannot see it.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import postcss, { type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'globals.css'), 'utf8');

/** WCAG AA for text of this size: 11px bold is not large. */
const READABLE = 4.5;

type Key = 'pad' | 'pad pad-lit' | 'pad pad-fault';
type State = 'hover' | 'active' | 'disabled';

const KEYS: [name: string, key: Key][] = [
  ['blue', 'pad pad-lit'],
  ['red', 'pad pad-fault'],
];
/** `h-8`, `h-9` and `h-10`, the three sizes of a button. */
const HEIGHTS = [32, 36, 40];

const keyRules: Rule[] = [];
postcss.parse(css).walkRules(/\.pad/, (rule) => void keyRules.push(rule));

/** Every class, attribute and pseudo-class counts one. `:is()` counts as its first choice. */
const specificity = (selector: string) =>
  selector.replace(/:is\(([^,)]*)[^)]*\)/g, '$1').match(/[.:[]/g)?.length ?? 0;

/** What the stylesheet gives a key in these states: per property, the declaration that wins. */
function styleOf(key: Key, states: State[] = [], { onDisplay = false } = {}): Map<string, string> {
  const surface = document.createElement('div');
  const button = document.createElement('button');
  surface.className = onDisplay ? 'glass' : 'plate';
  button.className = key;
  button.disabled = states.includes('disabled');
  for (const state of states) button.dataset[state] = '';
  surface.append(button);

  const won = new Map<string, { value: string; weight: number }>();
  for (const rule of keyRules) {
    for (const selector of rule.selectors) {
      // jsdom has no pointer, so an attribute stands in for these two.
      const testable = selector.replace(/:(hover|active)/g, '[data-$1]');
      if (selector.includes('::') || !button.matches(testable)) continue;
      const weight = specificity(selector);
      rule.walkDecls(({ prop, value }) => {
        if (weight >= (won.get(prop)?.weight ?? 0)) won.set(prop, { value, weight });
      });
    }
  }
  return new Map([...won].map(([prop, { value }]) => [prop, value]));
}

type Rgb = [number, number, number];

function hex(style: Map<string, string>, token: string): Rgb {
  const digits = style
    .get(token)
    ?.match(/^#(..)(..)(..)$/)
    ?.slice(1);
  if (!digits) throw new Error(`${token} is not a hex colour`);
  return digits.map((pair) => Number.parseInt(pair, 16)) as Rgb;
}

const mix = (from: Rgb, to: Rgb, share: number): Rgb =>
  from.map((channel, i) => channel + ((to[i] ?? 0) - channel) * share) as Rgb;

function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The face of a key: a sheen over a light spot that falls off to the rim. */
function readFace(style: Map<string, string>) {
  const background = style.get('background')?.replace(/\s+/g, ' ') ?? '';
  const sheen = background.match(
    /linear-gradient\(rgb\(255 255 255 \/ ([\d.]+)\), transparent (\d+)%\) padding-box/,
  );
  const spot = background.match(
    /radial-gradient\(\d+% (\d+)% at 50% (\d+)%, var\(--face-hot\), var\(--face-mid\) (\d+)%, var\(--face-rim\)\)/,
  );
  if (!sheen || !spot) throw new Error('The face of a key is drawn in another way now');
  const [, alpha, sheenEnd] = sheen.map(Number) as [number, number, number];
  const [, radius, centre, middle] = spot.map(Number) as [number, number, number, number];
  return { alpha, sheenEnd, radius, centre, middle };
}

/** The colour a key gives its text: the one it names, or the variable behind it. */
function textColour(style: Map<string, string>): Rgb {
  const colour = style
    .get('color')
    ?.replace(/var\((--[\w-]+)\)/, (_, name) => style.get(name) ?? '');
  const channels = colour?.match(/^rgb\((\d+) (\d+) (\d+)\)$/)?.slice(1);
  if (!channels) throw new Error(`The text of a key is ${colour}, which cannot be read here`);
  return channels.map(Number) as Rgb;
}

/** The lowest contrast of the text over the rows that the capitals cover, in the lightest column. */
function lowestContrast(key: Key, height: number, states: State[] = []): number {
  const style = styleOf(key, states);
  const face = readFace(style);
  const [hot, mid, rim] = ['--face-hot', '--face-mid', '--face-rim'].map((token) =>
    hex(style, token),
  ) as [Rgb, Rgb, Rgb];
  // A filter changes the face and the text in a way that is not worked out here, so there is none.
  expect(style.get('filter') ?? 'none').toBe('none');
  const text = textColour(style);

  // Capitals of 11px Segoe UI on a line of 11px: from 3.15px above its middle to 4.55px below.
  const border = 3;
  const inside = height - 2 * border;
  const firstRow = Math.floor(inside / 2 - 3.15);
  const lastRow = Math.ceil(inside / 2 + 4.55) - 1;

  let lowest = Number.POSITIVE_INFINITY;
  for (let row = firstRow; row <= lastRow; row += 1) {
    const y = ((row + 0.5) / inside) * 100;
    const fall = (Math.abs(y - face.centre) / face.radius) * 100;
    const spot =
      fall < face.middle
        ? mix(hot, mid, fall / face.middle)
        : mix(mid, rim, Math.min(1, (fall - face.middle) / (100 - face.middle)));
    const sheen = face.alpha * Math.max(0, 1 - y / face.sheenEnd);
    const ground = mix(spot, [255, 255, 255], sheen);
    lowest = Math.min(lowest, (luminance(text) + 0.05) / (luminance(ground) + 0.05));
  }
  return lowest;
}

/** The light around a key in these states, or null when it has none. */
function glowOf(key: Key, states: State[] = [], surface = {}) {
  const style = styleOf(key, states, surface);
  const shadow = style.get('box-shadow')?.replace('var(--halo)', style.get('--halo') ?? '') ?? '';
  const glow = shadow.match(/(?:^|,\s*)0 0 (\d+)px (?:(\d+)px )?rgb\([\d ]+\/ ([\d.]+)\)$/);
  if (!glow) return null;
  return { reach: Number(glow[1]) + Number(glow[2] ?? 0), strength: Number(glow[3]) };
}

describe.each(KEYS)('the %s key', (_name, key) => {
  it.each(HEIGHTS)('keeps its text readable at %ipx, at rest and under the pointer', (height) => {
    expect(lowestContrast(key, height)).toBeGreaterThanOrEqual(READABLE);
    expect(lowestContrast(key, height, ['hover'])).toBeGreaterThanOrEqual(READABLE);
  });

  it('answers the pointer with a wider and stronger glow', () => {
    const rest = glowOf(key);
    const hover = glowOf(key, ['hover']);
    expect(rest).not.toBeNull();
    expect(hover?.reach).toBeGreaterThan(rest?.reach ?? 0);
    expect(hover?.strength).toBeGreaterThan(rest?.strength ?? 0);
  });

  it('has no glow while it is pressed, switched off, or drawn on a display', () => {
    expect(glowOf(key, ['hover', 'active'])).toBeNull();
    expect(glowOf(key, ['hover', 'disabled'])).toBeNull();
    expect(glowOf(key, ['hover'], { onDisplay: true })).toBeNull();
  });

  it('goes in at once when it is pressed', () => {
    expect(styleOf(key, ['hover', 'active']).get('transition')).toBe('none');
  });

  it('keeps its colour under the pointer on a display', () => {
    const ground = (states: State[]) => styleOf(key, states, { onDisplay: true }).get('background');
    expect(ground(['hover'])).toMatch(/^#/);
    expect(ground(['hover'])).toBe(ground([]));
    expect(ground(['hover', 'disabled'])).toBe('transparent');
  });
});

it('gives the blue and the red key a line under the pointer where the system sets the colours', () => {
  // Forced colours draw no shadow, so the glow is not there.
  const lines: string[] = [];
  postcss.parse(css).walkAtRules('media', (media) => {
    if (media.params !== '(forced-colors: active)') return;
    media.walkDecls('outline', ({ parent, value }) => {
      lines.push(`${(parent as Rule).selector} ${value}`);
    });
  });
  expect(lines).toEqual([':is(.pad-lit, .pad-fault):hover:enabled 2px solid Highlight']);
});

it('still brightens the black key under the pointer', () => {
  expect(styleOf('pad', ['hover']).get('filter')).toMatch(/^brightness\(1\.\d+\)$/);
});
