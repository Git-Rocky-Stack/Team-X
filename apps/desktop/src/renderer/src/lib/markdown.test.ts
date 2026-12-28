import { describe, expect, it } from 'vitest';

import { parseBlocks, parseInline } from './markdown.js';

describe('parseBlocks', () => {
  it('splits headings, paragraphs, lists, rules and fences', () => {
    const blocks = parseBlocks(
      '## Plan\nFirst line\nsecond line\n\n- one\n- two\n\n---\n```ts\nconst a = 1;\n```',
    );
    expect(blocks).toEqual([
      { kind: 'heading', text: 'Plan' },
      { kind: 'paragraph', text: 'First line\nsecond line' },
      {
        kind: 'list',
        items: [
          { text: 'one', marker: null, depth: 0 },
          { text: 'two', marker: null, depth: 0 },
        ],
      },
      { kind: 'rule' },
      { kind: 'code', text: 'const a = 1;' },
    ]);
  });

  it('keeps the written numbers, nested items and wrapped lines in one list', () => {
    expect(parseBlocks('3. three\n   - detail\n     wrapped\n4. four')).toEqual([
      {
        kind: 'list',
        items: [
          { text: 'three', marker: '3.', depth: 0 },
          { text: 'detail wrapped', marker: null, depth: 1 },
          { text: 'four', marker: '4.', depth: 0 },
        ],
      },
    ]);
  });

  it('treats an unclosed fence as code, the way a streaming reply arrives', () => {
    expect(parseBlocks('```\nhalf')).toEqual([{ kind: 'code', text: 'half' }]);
  });
});

describe('parseInline', () => {
  it('reads bold, italic, code and http links', () => {
    expect(
      parseInline('**Delegated** to *Mateo*, see `api.ts` and [docs](https://example.com/a)'),
    ).toEqual([
      { kind: 'strong', text: 'Delegated' },
      { kind: 'text', text: ' to ' },
      { kind: 'emphasis', text: 'Mateo' },
      { kind: 'text', text: ', see ' },
      { kind: 'code', text: 'api.ts' },
      { kind: 'text', text: ' and ' },
      { kind: 'link', text: 'docs', href: 'https://example.com/a' },
    ]);
  });

  it('leaves arithmetic, snake_case and non-http links alone', () => {
    for (const text of ['2 * 3 * 4', 'use my_snake_case', '[x](javascript:alert(1))']) {
      expect(parseInline(text)).toEqual([{ kind: 'text', text }]);
    }
  });
});
