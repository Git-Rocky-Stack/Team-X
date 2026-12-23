import { describe, expect, it } from 'vitest';

import { capabilityOf, pathArguments, toolRefusal } from './tool-permissions.js';

const refusal = (toolName: string, allowed: string[], denied: string[] = [], serverName?: string) =>
  toolRefusal({ toolName, serverName }, { allowed, denied });

describe('capabilityOf', () => {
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
    ['search_documentation', null],
    ['create_issue', null],
    ['profile_user', null],
  ])('%s is %s', (toolName, capability) => {
    expect(capabilityOf(toolName)).toBe(capability);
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

  it('leaves tools that do not touch the disk alone', () => {
    expect(pathArguments('create_issue', { path: '/triage' })).toEqual([]);
    expect(pathArguments('fetch', { path: '/v1/status' })).toEqual([]);
  });
});
