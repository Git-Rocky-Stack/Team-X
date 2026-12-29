const BLOCKS =
  'p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre, details, summary, hr';

/**
 * GitHub sends the notes of a release as HTML, and the Updates panel shows plain
 * text. The parsed document is never put into the page: nothing in it runs or
 * loads. Links keep their words and lose their address.
 */
export function notesAsText(notes: string): string {
  const { body } = new DOMParser().parseFromString(notes, 'text/html');
  const all = (selector: string) => body.querySelectorAll<HTMLElement>(selector);
  if (!body.querySelector(BLOCKS)) return notes;

  // What is struck out does not hold any more, so it is not read out either.
  for (const el of all('svg, script, style, del, s')) el.remove();
  const words = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const text = words.currentNode as Text;
    if (!text.parentElement?.closest('pre')) text.data = text.data.replace(/\s+/g, ' ');
  }

  for (const el of all('br')) el.replaceWith('\n');
  for (const el of all('img')) el.replaceWith(el.getAttribute('alt') ?? '');
  for (const el of all(':is(td, th) + :is(td, th)')) el.prepend(' | ');
  for (const el of all('tr')) el.append('\n');
  for (const el of all(BLOCKS)) {
    const next = el.nextSibling;
    // Words right after a command must not look like a part of it.
    if (next?.nodeType === Node.TEXT_NODE && next.textContent?.trim()) el.after('\n');
    if (!el.parentElement?.closest('li')) el.append('\n\n');
    else if (!el.matches('ul, ol')) el.prepend('\n');
  }
  for (const list of all('ul, ol')) {
    let number = list instanceof HTMLOListElement ? list.start : null;
    for (const el of list.children) {
      if (el.tagName === 'LI') el.prepend(number === null ? '\n- ' : `\n${number++}. `);
    }
  }

  return (body.textContent ?? '')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/^(-|\d+\.)\n+/gm, '$1 ')
    .replace(/ {2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
