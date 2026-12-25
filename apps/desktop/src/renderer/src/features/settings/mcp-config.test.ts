import { describe, expect, it } from 'vitest';

import { type McpServerDraft, buildMcpConfig } from './mcp-config.js';

const draft: McpServerDraft = {
  transport: 'stdio',
  command: ' npx ',
  args: '-y\nserver-filesystem, C:\\Projects\n',
  env: '',
  url: '',
};

describe('buildMcpConfig', () => {
  it('splits arguments on lines and commas', () => {
    expect(JSON.parse(buildMcpConfig(draft))).toEqual({
      command: 'npx',
      args: ['-y', 'server-filesystem', 'C:\\Projects'],
      env: {},
    });
  });

  it('keeps only the address for a server reached over the network', () => {
    const config = buildMcpConfig({ ...draft, transport: 'sse', url: ' https://mcp.example.com ' });
    expect(JSON.parse(config)).toEqual({ url: 'https://mcp.example.com' });
  });

  it('carries environment variables', () => {
    expect(JSON.parse(buildMcpConfig({ ...draft, env: '{"TOKEN": "abc"}' })).env).toEqual({
      TOKEN: 'abc',
    });
  });

  // Unreadable text used to be dropped, so a server started without its token.
  it.each(['{bad', '["TOKEN"]', '"TOKEN"', 'null', '{"PORT": 8080}'])(
    'refuses %s as an environment instead of dropping it',
    (env) => {
      expect(() => buildMcpConfig({ ...draft, env })).toThrow(/Write the environment as JSON/);
    },
  );
});
