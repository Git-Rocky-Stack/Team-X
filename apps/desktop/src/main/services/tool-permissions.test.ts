import { describe, expect, it } from 'vitest';

import { capabilitiesOf, pathArguments, toolRefusal } from './tool-permissions.js';

const refusal = (toolName: string, allowed: string[], denied: string[] = [], serverName?: string) =>
  toolRefusal({ toolName, serverName }, { allowed, denied });

describe('capabilitiesOf', () => {
  it.each([
    ['read_file', 'filesystem.read'],
    ['read_multiple_files', 'filesystem.read'],
    ['list_directory', 'filesystem.read'],
    ['getFileInfo', 'filesystem.read'],
    ['write_file', 'filesystem.write'],
    ['edit_file', 'filesystem.write'],
    ['create_directory', 'filesystem.write'],
    ['move_file', 'filesystem.write'],
    ['deleteFolder', 'filesystem.write'],
    ['mkdir', 'filesystem.write'],
    ['search_and_replace_in_file', 'filesystem.write'],
    ['bash', 'shell'],
    ['execute_command', 'shell'],
    ['run_terminal_cmd', 'shell'],
    ['browse', 'network'],
    ['fetch', 'network'],
    ['fetch_url', 'network'],
    ['web_search', 'network'],
    ['download_file', 'filesystem.write'],
    ['start_process', 'shell'],
    ['list_processes', 'shell'],
    ['run_script', 'shell'],
    ['run_python', 'shell'],
    ['runCode', 'shell'],
    ['spawn', 'shell'],
    ['python_repl', 'shell'],
  ])('%s is %s', (toolName, capability) => {
    expect(capabilitiesOf(toolName)).toEqual([capability]);
  });

  it.each([
    'search_documentation',
    'create_issue',
    'profile_user',
    'process_refund',
    'run_report',
    'list_workflow_runs',
  ])('%s does nothing to this machine', (toolName) => expect(capabilitiesOf(toolName)).toEqual([]));

  it('names everything a tool does, and running a command first', () => {
    expect(capabilitiesOf('execute_command_in_directory')).toEqual(['shell', 'filesystem.write']);
    expect(capabilitiesOf('fetch_file')).toEqual(['filesystem.write', 'network']);
  });
});

describe('toolRefusal', () => {
  it('lets everything through when nothing is listed', () => {
    expect(refusal('read_file', [])).toBeNull();
  });

  it('matches a tool by its own name', () => {
    expect(refusal('create_issue', ['create_issue'])).toBeNull();
    expect(refusal('create_issue', ['close_issue'])).toBe('not-allowlisted');
    expect(refusal('create_issue', [], ['create_issue'])).toBe('explicit-deny');
  });

  it('allows every tool for the wildcard, and still honours a denial', () => {
    expect(refusal('create_issue', ['*'])).toBeNull();
    expect(refusal('bash', ['*'], ['shell'])).toBe('explicit-deny');
    expect(refusal('create_issue', [], ['*'])).toBe('explicit-deny');
  });

  it('covers the tools a capability stands for', () => {
    const readOnly = ['filesystem.read', 'vault.search'];
    expect(refusal('read_file', readOnly)).toBeNull();
    expect(refusal('write_file', readOnly)).toBe('not-allowlisted');
    expect(refusal('bash', readOnly)).toBe('not-allowlisted');
  });

  it('denies a tool for anything it does, and allows it for the main thing', () => {
    const tool = 'execute_command_in_directory';
    expect(refusal(tool, [], ['shell'])).toBe('explicit-deny');
    expect(refusal(tool, [], ['filesystem_write'])).toBe('explicit-deny');
    expect(refusal(tool, ['shell'])).toBeNull();
    expect(refusal(tool, ['filesystem.write'])).toBe('not-allowlisted');
  });

  it('denies every tool that runs code along with the shell', () => {
    for (const tool of ['start_process', 'run_script', 'run_python', 'bash']) {
      expect([tool, refusal(tool, [], ['shell'])]).toEqual([tool, 'explicit-deny']);
    }
  });

  it('reads the underscore spelling that role packs use', () => {
    expect(refusal('write_file', [], ['shell', 'filesystem_write'])).toBe('explicit-deny');
    expect(refusal('read_file', [], ['shell', 'filesystem_write'])).toBeNull();
  });

  it('goes by what a tool is known to do before what its name suggests', () => {
    const git = { toolName: 'git', capability: 'shell' } as const;
    expect(toolRefusal(git, { allowed: [], denied: ['shell'] })).toBe('explicit-deny');
    expect(toolRefusal(git, { allowed: ['shell'], denied: [] })).toBeNull();
    expect(toolRefusal(git, { allowed: ['filesystem.read'], denied: [] })).toBe('not-allowlisted');

    const list = { toolName: 'filesystem', capability: 'filesystem.read' } as const;
    expect(toolRefusal(list, { allowed: ['filesystem.read'], denied: [] })).toBeNull();
    expect(toolRefusal(list, { allowed: [], denied: ['filesystem_write'] })).toBeNull();
  });

  it('covers every tool of a server named in the list', () => {
    expect(refusal('query-docs', ['context7'], [], 'Context7')).toBeNull();
    expect(refusal('query-docs', ['episodic-memory'], [], 'Episodic Memory')).toBeNull();
    expect(refusal('query-docs', ['browse'], [], 'Context7')).toBe('not-allowlisted');
    expect(refusal('query-docs', [], ['context7'], 'Context7')).toBe('explicit-deny');
  });

  // Up to v3.6.0 only Latin letters and digits counted, so a permission for one opened the other.
  it.each([
    ['Cyrillic', '\u041F\u043E\u0433\u043E\u0434\u0430', '\u0424\u0430\u0439\u043B\u044B'],
    ['Chinese', '\u5929\u6C14', '\u6587\u4EF6'],
    ['Arabic', '\u0627\u0644\u0637\u0642\u0633', '\u0645\u0644\u0641\u0627\u062A'],
    ['no letters', '\u2600', '\u2601'],
    ['the same digit', '\u5929\u6C14 1', '\u6587\u4EF6 1'],
    ['one letter that only looks Latin', 'Slack', '\u0405lack'],
    ['an accent', 'Caf\u00E9', 'Caf'],
  ])('keeps two servers apart: %s', (_name, one, other) => {
    expect(refusal('query-docs', [one], [], one)).toBeNull();
    expect(refusal('query-docs', [one], [], other)).toBe('not-allowlisted');
    expect(refusal('query-docs', [other], [], one)).toBe('not-allowlisted');
    expect(refusal('query-docs', [], [one], one)).toBe('explicit-deny');
  });

  // Each pair is one name, written in two ways.
  it.each([
    ['a picture with a sign of its own', 'tools', '\u{1F6E0}\uFE0F Tools'],
    ['a picture at the end', 'Slack', 'Slack \u2764\uFE0F'],
    ['a picture', 'Files', '\u{1F4C1} Files'],
    ['a picture beside another script', '\u5929\u6C14', '\u{1F6E0}\uFE0F \u5929\u6C14'],
    [
      'Cyrillic',
      '\u041C\u043E\u0439 \u0441\u043A\u043B\u0430\u0434',
      '\u041C\u043E\u0438\u0306 \u0441\u043A\u043B\u0430\u0434',
    ],
    ['an accent', 'Caf\u00E9', 'Cafe\u0301'],
    ['Japanese', '\u30AC\u30A4\u30C9', '\u30AB\u3099\u30A4\u30C8\u3099'],
    ['Korean', '\uB3C4\uAD6C', '\u1103\u1169\u1100\u116E'],
  ])('knows a server however its name is stored: %s', (_name, one, other) => {
    for (const [rule, server] of [
      [one, other],
      [other, one],
    ] as const) {
      expect(refusal('query-docs', [rule], [], server)).toBeNull();
      expect(refusal('query-docs', [], [rule], server)).toBe('explicit-deny');
    }
  });

  // A permission has to be exact. A denial that no longer closes says nothing, so it stays as wide
  // as it was: this is how v3.6.0 compared two names.
  describe('a denial of a server', () => {
    const latin = (name: string) =>
      name
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean)
        .join(' ');
    const NAMES = [
      ...['Slack', 'slack', 'mySlack', 'Slack 2', '2', 'Caf\u00E9', 'Cafe\u0301', 'Caf'],
      ...[
        '\u0130\u015E',
        'i\u015F',
        '\u0131\u015F',
        'I\u015E',
        'GR\u00D6SSE',
        'gr\u00F6\u00DFe',
        'Gr\u00F6sse',
      ],
      ...[
        '\uFF33lack',
        '\uFF33\uFF4C\uFF41\uFF43\uFF4B',
        '\u0405lack',
        '\u5929\u6C14',
        '\u5929\u6C14 1',
        '\u6587\u4EF6 1',
      ],
      ...[
        '\u062E\u0627\u0646\u0647\u200C\u0647\u0627',
        '\u062E\u0627\u0646\u0647\u0647\u0627',
        '\u2600',
        '-',
      ],
    ];
    const DRESS = [
      (name: string) => name,
      (name: string) => `\u{1F6E0}\uFE0F ${name}`,
      (name: string) => `${name}\u2764\uFE0F`,
      (name: string) => `${name}\u0301`,
      (name: string) => `${name} \u56E2\u961F`,
      (name: string) => name.normalize('NFD').toUpperCase(),
    ];
    const servers = NAMES.flatMap((name) => DRESS.map((dress) => dress(name)));

    it('closes no less than it did up to v3.6.0', () => {
      const pairs = servers.flatMap((rule) => servers.map((server) => [rule, server] as const));
      const closed = pairs.filter(([rule, server]) => latin(rule) === latin(server));
      expect(closed.length).toBeGreaterThan(servers.length);
      expect(
        closed.filter(([rule, server]) => refusal('query-docs', [], [rule], server) === null),
      ).toEqual([]);
    });

    it.each([
      ['a letter that only looks Latin', 'Slack', '\u0405lack'],
      ['another number', '\u5929\u6C14 1', '\u5929\u6C14 2'],
      ['other Latin letters', '\u5929\u6C14 w', '\u6587\u4EF6 f'],
      ['another script', 'Files', '\u0424\u0430\u0439\u043B\u044B'],
    ])('leaves others open: %s', (_name, one, other) => {
      expect(refusal('query-docs', [], [one], other)).toBeNull();
      expect(refusal('query-docs', [], [other], one)).toBeNull();
    });

    it.each([
      ['Shell', 'execute_command'],
      ['Filesystem Write', 'write_file'],
      ['network', 'fetch_page'],
    ])('closes no less when it is about what a tool does: %s', (name, tool) => {
      for (const dress of DRESS) {
        const rule = dress(name);
        expect([rule, refusal(tool, [], [rule])]).toEqual([
          rule,
          latin(rule) === latin(name) ? 'explicit-deny' : null,
        ]);
      }
    });

    it('says nothing about a tool of the app itself', () => {
      expect(refusal('query-docs', [], ['\u5929\u6C14'])).toBeNull();
    });
  });

  it('knows a server in another case or spelling, in any script', () => {
    const name = '\u041C\u043E\u0439-\u0421\u043A\u043B\u0430\u0434';
    const typed = '\u043C\u043E\u0439 \u0441\u043A\u043B\u0430\u0434';
    expect(refusal('query-docs', [typed], [], name)).toBeNull();
    expect(refusal('query-docs', [], [typed], name)).toBe('explicit-deny');
  });
});

describe('pathArguments', () => {
  it('collects every path a file tool is given', () => {
    expect(pathArguments('read_file', { path: 'C:/a.md', head: 3 })).toEqual(['C:/a.md']);
    expect(pathArguments('read_multiple_files', { paths: ['C:/a', 'C:/b'] })).toEqual([
      'C:/a',
      'C:/b',
    ]);
    expect(pathArguments('move_file', { source: 'C:/a', destination: 'D:/b' })).toEqual([
      'C:/a',
      'D:/b',
    ]);
    expect(pathArguments('write_file', { file_path: 'C:/a', content: 'C:/not a path' })).toEqual([
      'C:/a',
    ]);
  });

  it('collects the folder a command runs in', () => {
    expect(pathArguments('execute_command', { command: 'dir', cwd: 'C:/work' })).toEqual([
      'C:/work',
    ]);
  });

  it('knows the other names servers give a path', () => {
    const names = [
      'filename',
      'file_name',
      'filePath',
      'workingDirectory',
      'directories',
      'dest',
      'target',
      'uri',
    ];
    for (const name of names) {
      expect([name, pathArguments('write_file', { [name]: 'notes/a.txt' })]).toEqual([
        name,
        ['notes/a.txt'],
      ]);
    }
  });

  it('looks inside lists and objects', () => {
    expect(
      pathArguments('read_files', {
        files: [{ path: 'C:/a' }, { path: 'C:/b' }],
        options: { cwd: 'C:/c' },
      }),
    ).toEqual(['C:/a', 'C:/b', 'C:/c']);
    expect(pathArguments('write_files', { files: { 'C:/a': 'text' } })).toContain('C:/a');
  });

  it('finds a full path whatever the tool or the argument is called', () => {
    expect(pathArguments('git_status', { repo_path: 'C:\\secret' })).toEqual(['C:\\secret']);
    expect(pathArguments('git_status', { repo_path: '/home/ada/secret' })).toEqual([
      '/home/ada/secret',
    ]);
    for (const place of ['C:\\secret', '\\\\server\\share', '~/secret', '../secret']) {
      expect(pathArguments('summarize', { input: place })).toEqual([place]);
    }
  });

  it('reads a file address as the path it stands for', () => {
    expect(pathArguments('fetch', { url: 'file:///C:/secret/a%20b.txt' })).toEqual([
      'C:\\secret\\a b.txt',
    ]);
    expect(pathArguments('fetch', { url: 'file:///home/ada/a.txt' })).toEqual(['/home/ada/a.txt']);
    expect(pathArguments('fetch', { url: 'file://server/share/a.txt' })).toEqual([
      '\\\\server\\share\\a.txt',
    ]);
  });

  it('leaves alone what is not a place on this machine', () => {
    expect(pathArguments('fetch', { path: '/v1/status', url: 'https://example.com/a' })).toEqual(
      [],
    );
    expect(pathArguments('download_file', { uri: 'https://example.com/a' })).toEqual([]);
    expect(pathArguments('create_issue', { source: 'import', title: 'C: drive is full' })).toEqual(
      [],
    );
    expect(
      pathArguments('edit_file', { path: 'C:/a', file_text: 'C:/b', newText: '../c' }),
    ).toEqual(['C:/a']);
  });
});
