/**
 * The rules of DESIGN.md that a machine can check, over every renderer source
 * file. A failure lists each place that breaks the rule.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import postcss from 'postcss';
import tailwind from 'tailwindcss';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';

import tailwindConfig from '../../tailwind.config.js';

const stylesDir = dirname(fileURLToPath(import.meta.url));
const srcRoot = join(stylesDir, '..');
const css = readFileSync(join(stylesDir, 'globals.css'), 'utf8');

/** Dashes, arrows, math signs, box drawing, dingbats, bullets, middle dots and emoji. */
const GLYPH =
  /[\u2012-\u2015\u2190-\u21ff\u2200-\u23ff\u2500-\u27bf\u2900-\u2bff\u00ab\u00b7\u00bb\u00d7\u2022\u2039\u203a]|\p{Extended_Pictographic}/u;

/** Files that must name a glyph to take it out of what a model or an old record wrote. */
const READS_GLYPHS = new Set(['lib/markdown.ts']);

const ICON_PACKAGE =
  /^(?:lucide-react|react-icons|@radix-ui\/react-icons|@heroicons|@phosphor-icons)/;

/** Off the scale by construction: type, colour and spacing come from tokens. */
const ARBITRARY_TOKEN =
  /^(?:[\w-]+:)*-?(?:p[xytrbl]?|m[xytrbl]?|gap(?:-[xy])?|space-[xy]|text|leading|tracking|font|rounded(?:-[a-z]+)?|bg|border|shadow)-\[/;

/** A text size already sets its weight. Loops that pulse or spin say nothing a word does not. */
const RETIRED_UTILITY =
  /^(?:[\w-]+:)*(?:font-(?:thin|light|normal|medium|semibold|bold|extrabold|black)|animate-(?:pulse|spin|ping|bounce))$/;

/** Primitives of earlier looks. They stay gone. */
const RETIRED_NAME =
  /mission-(?:shell|select|chrome)|\bbrand-selected\b|\bcap-select\b|\bchooserCap|\b(?:LampTile|LcdWell|HexBolt|VuMeter|Faceplate|RecessedWell|MetricTile|StripeHeader|ShiftToggle|AnnunciatorRail|ScrollArea)\b/;

interface SourceFile {
  path: string;
  ast: ts.SourceFile;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return full === join(srcRoot, 'test') ? [] : walk(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.|test-setup/.test(entry.name) ? [full] : [];
  });
}

const files: SourceFile[] = walk(srcRoot).map((full) => ({
  path: relative(srcRoot, full).split(sep).join('/'),
  ast: ts.createSourceFile(
    full,
    readFileSync(full, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    full.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  ),
}));

function visit(node: ts.Node, enter: (node: ts.Node) => void) {
  enter(node);
  ts.forEachChild(node, (child) => visit(child, enter));
}

/** Runs `check` on every node and returns `file:line message` for each hit. */
function offenders(check: (node: ts.Node, file: SourceFile) => string | string[] | null) {
  const found: string[] = [];
  for (const file of files) {
    visit(file.ast, (node) => {
      const line = () => file.ast.getLineAndCharacterOfPosition(node.getStart(file.ast)).line + 1;
      for (const message of [check(node, file) ?? []].flat()) {
        found.push(`${file.path}:${line()} ${message}`);
      }
    });
  }
  return found;
}

function textOf(node: ts.Node): string | null {
  if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) return node.text;
  if (ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) return node.text;
  return null;
}

/** True inside a className, a cn() or cva() call, or a constant that is named as classes. */
function holdsClasses(node: ts.Node): boolean {
  if (ts.isJsxAttribute(node)) return /classname$/i.test(node.name.getText());
  if (ts.isCallExpression(node)) return /^(?:cn|cva)$/.test(node.expression.getText());
  if (ts.isVariableDeclaration(node)) return /class(?:es|name)?$/i.test(node.name.getText());
  return false;
}

function isComparison(node: ts.Node): boolean {
  return (
    ts.isCaseClause(node) ||
    (ts.isBinaryExpression(node) && /^[!=]==?$/.test(node.operatorToken.getText()))
  );
}

function classNamesIn(node: ts.Node): string[] {
  const text = textOf(node);
  if (text === null || ts.isJsxText(node) || isComparison(node.parent)) return [];
  let owner: ts.Node | undefined = node.parent;
  while (owner && !holdsClasses(owner)) {
    // JSX nested in a prop has its own className attributes.
    if (ts.isJsxElement(owner) || ts.isJsxSelfClosingElement(owner)) return [];
    if (ts.isPropertyAssignment(owner) && owner.name.getText() === 'defaultVariants') return [];
    owner = owner.parent;
  }
  return owner ? text.split(/\s+/).filter((name) => /^[!a-z[-]/i.test(name)) : [];
}

const report = (found: string[]) => `\n${found.join('\n')}\n`;

describe('words, not pictures', () => {
  it('draws no icons', () => {
    const found = offenders((node) => {
      if (ts.isImportDeclaration(node)) {
        const source = (node.moduleSpecifier as ts.StringLiteral).text;
        return ICON_PACKAGE.test(source) ? `imports ${source}` : null;
      }
      const tag =
        ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)
          ? node.tagName.getText()
          : '';
      return tag === 'svg' ? 'draws an <svg>' : null;
    });
    expect(found, report(found)).toEqual([]);
  });

  it('shows no dashes, arrows, bullets or emoji', () => {
    for (const shown of ['a \u2014 b', '\u2192', '1 \u00d7 2', '\u{1f680}'])
      expect(shown).toMatch(GLYPH);
    for (const fine of ['Saving\u2026', '\u201cquoted\u201d', 'Kova\u010d'])
      expect(fine).not.toMatch(GLYPH);
    const found = offenders((node, file) => {
      if (READS_GLYPHS.has(file.path)) return null;
      const glyph = textOf(node)?.match(GLYPH)?.[0];
      return glyph ? `shows ${JSON.stringify(glyph)}` : null;
    });
    expect(found, report(found)).toEqual([]);
  });
});

describe('one system', () => {
  let defined: Set<string>;

  beforeAll(async () => {
    const used = new Set<string>();
    for (const file of files) {
      visit(file.ast, (node) => {
        for (const name of classNamesIn(node)) used.add(name);
      });
    }
    const { root } = await postcss([
      tailwind({ ...tailwindConfig, content: [{ raw: [...used].join(' '), extension: 'html' }] }),
    ]).process(css, { from: join(stylesDir, 'globals.css') });
    defined = new Set();
    root.walkRules((rule) => {
      for (const [, name] of rule.selector.matchAll(/\.((?:\\[0-9a-f]{1,6} ?|\\.|[\w-])+)/gi)) {
        defined.add(
          (name ?? '').replace(/\\([0-9a-f]{1,6}) ?|\\(.)/gi, (_, hex: string, char: string) =>
            hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : char,
          ),
        );
      }
    });
  });

  it('uses only class names that a stylesheet defines', () => {
    expect(defined.has('plate')).toBe(true);
    const found = offenders((node) =>
      classNamesIn(node)
        .filter((name) => !defined.has(name) && name !== 'group' && name !== 'peer')
        .map((name) => `uses undefined ${name}`),
    );
    expect(found, report(found)).toEqual([]);
  });

  it('takes type, colour and spacing from the scales', () => {
    const found = offenders((node) =>
      classNamesIn(node)
        .filter((name) => ARBITRARY_TOKEN.test(name) || RETIRED_UTILITY.test(name))
        .map((name) => `uses ${name}`),
    );
    expect(found, report(found)).toEqual([]);
  });

  it('keeps the primitives of earlier looks gone', () => {
    const found = offenders((node) => {
      const name = ts.isIdentifier(node) ? node.text : textOf(node);
      const match = name?.match(RETIRED_NAME)?.[0];
      return match ? `mentions ${match}` : null;
    });
    expect(found, report(found)).toEqual([]);
    expect(css).not.toMatch(RETIRED_NAME);
    expect(existsSync(join(srcRoot, 'features/mission'))).toBe(false);
  });

  it('sets no text under 12px, and only capitals at 11px', () => {
    const tokens = Object.values(tailwindConfig.theme.fontSize).map(([size]) =>
      Number.parseFloat(size),
    );
    expect(Math.min(...tokens)).toBeGreaterThanOrEqual(12);

    const sized: { selector: string; size: number; capitals: boolean }[] = [];
    postcss.parse(css).walkRules((rule) => {
      rule.walkDecls(/^font(?:-size)?$/, ({ value }) => {
        const size = Number.parseFloat(value.match(/([\d.]+)px/)?.[1] ?? '');
        if (Number.isNaN(size)) return;
        const capitals = rule.nodes.some(
          (node) =>
            node.type === 'decl' && node.prop === 'text-transform' && node.value === 'uppercase',
        );
        sized.push({ selector: rule.selector, size, capitals });
      });
    });
    expect(sized.length).toBeGreaterThan(5);
    const found = sized
      .filter(({ size, capitals }) => size < (capitals ? 11 : 12))
      .map(({ selector, size }) => `${selector} sets ${size}px`);
    expect(found, report(found)).toEqual([]);
  });
});
