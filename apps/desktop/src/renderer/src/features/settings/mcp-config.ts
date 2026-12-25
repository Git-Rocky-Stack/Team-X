export interface McpServerDraft {
  transport: 'stdio' | 'sse';
  command: string;
  /** Arguments, one per line or separated by commas. */
  args: string;
  /** A JSON object of environment variables. Empty means none. */
  env: string;
  url: string;
}

const ENV_FORMAT = 'Write the environment as JSON with text values, such as {"TOKEN": "abc"}.';

/** Throws, saying what is expected, when the text is anything but an object of strings. */
function parseEnvironment(text: string): Record<string, string> {
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(ENV_FORMAT);
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    Array.isArray(parsed) ||
    Object.values(parsed).some((value) => typeof value !== 'string')
  ) {
    throw new Error(ENV_FORMAT);
  }
  return parsed as Record<string, string>;
}

/** The stored form of a server's connection. Throws when the environment cannot be read. */
export function buildMcpConfig(draft: McpServerDraft): string {
  if (draft.transport === 'sse') return JSON.stringify({ url: draft.url.trim() });
  return JSON.stringify({
    command: draft.command.trim(),
    args: draft.args
      .split(/\r?\n|,/)
      .map((arg) => arg.trim())
      .filter(Boolean),
    env: parseEnvironment(draft.env),
  });
}
