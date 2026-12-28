/**
 * The slice of Markdown that models actually write in chat: fences, headings,
 * lists, rules, bold, italic, inline code and links. Anything else stays the
 * text it was. Output is data, never HTML, so nothing here can inject markup.
 */

export type InlineToken =
  | { kind: 'text' | 'strong' | 'emphasis' | 'code'; text: string }
  | { kind: 'link'; text: string; href: string };

export interface ListItem {
  text: string;
  /** The author's own number ("3."), or null for an unordered item. */
  marker: string | null;
  depth: number;
}

export type Block =
  | { kind: 'paragraph' | 'heading'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'list'; items: ListItem[] }
  | { kind: 'rule' };

const FENCE = /^\s*```/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/;
const RULE = /^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
const LIST_ITEM = /^(\s*)(?:[-*+]|(\d{1,9})[.)])\s+(.*)$/;

export function parseBlocks(source: string): Block[] {
  const lines = source.split(/\r?\n/);
  const blocks: Block[] = [];
  let paragraph: string[] = [];

  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', text: paragraph.join('\n') });
    paragraph = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';

    if (FENCE.test(line)) {
      flush();
      const code: string[] = [];
      index += 1;
      // An unclosed fence is a reply still streaming: the rest is code.
      while (index < lines.length && !FENCE.test(lines[index] ?? '')) {
        code.push(lines[index] ?? '');
        index += 1;
      }
      blocks.push({ kind: 'code', text: code.join('\n') });
      continue;
    }

    if (line.trim() === '') {
      flush();
      continue;
    }

    if (RULE.test(line)) {
      flush();
      blocks.push({ kind: 'rule' });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: 'heading', text: heading[1] ?? '' });
      continue;
    }

    // A list stays open until a blank line or another kind of block ends it.
    const previous = blocks[blocks.length - 1];
    const openList =
      previous?.kind === 'list' && paragraph.length === 0 && (lines[index - 1] ?? '').trim() !== ''
        ? previous
        : null;

    const item = LIST_ITEM.exec(line);
    if (item) {
      flush();
      const entry: ListItem = {
        text: item[3] ?? '',
        marker: item[2] === undefined ? null : `${item[2]}.`,
        depth: (item[1] ?? '').length >= 2 ? 1 : 0,
      };
      if (openList) openList.items.push(entry);
      else blocks.push({ kind: 'list', items: [entry] });
      continue;
    }

    const lastItem = openList?.items[openList.items.length - 1];
    if (lastItem && /^\s{2,}/.test(line)) {
      lastItem.text += ` ${line.trim()}`;
      continue;
    }

    paragraph.push(line);
  }

  flush();
  return blocks;
}

const INLINE =
  /`([^`\n]+)`|\*\*(?=\S)([^\n]*?\S)\*\*|(?<![\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;

export function parseInline(source: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let cursor = 0;
  for (const match of source.matchAll(INLINE)) {
    if (match.index > cursor) {
      tokens.push({ kind: 'text', text: source.slice(cursor, match.index) });
    }
    const [whole, code, strong, emphasis, linkText, href] = match;
    if (code !== undefined) tokens.push({ kind: 'code', text: code });
    else if (strong !== undefined) tokens.push({ kind: 'strong', text: strong });
    else if (emphasis !== undefined) tokens.push({ kind: 'emphasis', text: emphasis });
    else if (linkText !== undefined && href !== undefined)
      tokens.push({ kind: 'link', text: linkText, href });
    cursor = match.index + whole.length;
  }
  if (cursor < source.length) tokens.push({ kind: 'text', text: source.slice(cursor) });
  return tokens;
}
