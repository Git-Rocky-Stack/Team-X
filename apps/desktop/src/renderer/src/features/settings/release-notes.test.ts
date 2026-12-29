/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';

import { notesAsText } from './release-notes.js';

describe('notesAsText', () => {
  it('reads GitHub notes as text', () => {
    const html = [
      '<div class="markdown-alert"><p class="title"><svg viewBox="0 0 1 1"><path d="M6 1"></path></svg>Warning</p>',
      '<p>Save your work<br>',
      'first.</p></div>',
      '<h2>Fixed</h2>',
      '<ul>',
      '<li><strong>Keys</strong> are saved &amp; found, see <a href="https://example.com/a">the guide</a>.</li>',
      '<li>Type <code>&lt;name&gt;</code>, not <code>&amp;lt;</code>.',
      '<ul>',
      '<li>Or <code>a&#39;b</code>.</li>',
      '</ul>',
      '</li>',
      '</ul>',
      '<table><thead><tr><th>System</th><th>File</th></tr></thead>',
      '<tbody>',
      '<tr>',
      '<td>Linux</td>',
      '<td>deb</td>',
      '</tr>',
      '</tbody></table>',
      '<pre><code>one',
      'two</code></pre>',
      '<p>Last\nline.</p>',
    ].join('\n');
    expect(notesAsText(html)).toBe(
      [
        'Warning',
        '',
        'Save your work',
        'first.',
        '',
        'Fixed',
        '',
        '- Keys are saved & found, see the guide.',
        '- Type <name>, not &lt;.',
        "- Or a'b.",
        '',
        'System | File',
        'Linux | deb',
        '',
        'one',
        'two',
        '',
        'Last line.',
      ].join('\n'),
    );
  });

  it.each([
    ['<ol><li>First</li><li>Second</li></ol>', '1. First\n2. Second'],
    ['<ol start="3">\n<li>Third</li>\n<li>Fourth</li>\n</ol>', '3. Third\n4. Fourth'],
    [
      '<ul>\n<li>\n<p>One.</p>\n<p>More.</p>\n</li>\n<li>\n<p>Two.</p>\n</li>\n</ul>',
      '- One.\nMore.\n- Two.',
    ],
    ['<ul><li>Run this:<pre><code>a\nb</code></pre></li></ul>', '- Run this:\na\nb'],
    [
      '<ul><li>Run this:<pre><code>a</code></pre>then restart</li></ul>',
      '- Run this:\na\nthen restart',
    ],
    ['<p>Do <del>not</del> delete</p>', 'Do delete'],
    ['<details><summary>Title</summary>Body</details><p>End</p>', 'Title\n\nBody\n\nEnd'],
    ['<p>See <img alt="the chart" src="x"></p>', 'See the chart'],
    ['<p>it&#x27;s &apos;fine&apos; <a title="a > b" href="x">link</a></p>', "it's 'fine' link"],
    ['<p>a</p><!-- hidden --><hr><p>b</p>', 'a\n\nb'],
  ])('reads %s', (html, text) => {
    expect(notesAsText(html)).toBe(text);
  });

  it('leaves plain text alone', () => {
    expect(notesAsText('Use List<string>\n  and keep\n  lines')).toBe(
      'Use List<string>\n  and keep\n  lines',
    );
    expect(notesAsText('Two lines,\n  a < b & c > d.')).toBe('Two lines,\n  a < b & c > d.');
  });

  it('shows no code, whatever arrives', () => {
    expect(
      notesAsText(
        '<p>One</p><script>alert(1)</script><style>p{}</style><!-- note --><scr<script>ipt>two',
      ),
    ).not.toMatch(/alert|p\{\}|note|<script/);
    expect(notesAsText('<p>Not closed <b>bold')).toBe('Not closed bold');
  });
});
