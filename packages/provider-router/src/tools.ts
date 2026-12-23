/**
 * Turns tool specs with a JSON Schema, as MCP describes them, into the AI SDK's
 * tools. It lives here because only this package may touch the `ai` package.
 */

import { jsonSchema, tool } from 'ai';

/**
 * A tool the model may call. Leave `execute` out when the caller runs the tool
 * itself: the SDK calls it for every tool call it sees, even in the last step.
 */
export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute?: (args: never) => Promise<unknown>;
}

/** The tools by name, as `ProviderStreamFn` takes them. */
export function buildProviderTools(specs: ToolSpec[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const { name, description, inputSchema, execute } of specs) {
    const definition = { description, inputSchema: jsonSchema(inputSchema) };
    result[name] = execute
      ? tool({ ...definition, execute: execute as (args: unknown) => Promise<unknown> })
      : tool(definition);
  }
  return result;
}
