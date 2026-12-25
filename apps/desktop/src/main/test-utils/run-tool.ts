import type { ToolSpec } from '@team-x/provider-router';

/**
 * Calls a tool the way a model does. A list of tools types the arguments as `never`, because each
 * tool has its own; the tool itself checks what it receives.
 */
export async function runTool(tool: ToolSpec | undefined, args: unknown): Promise<unknown> {
  if (!tool?.execute) throw new Error(`expected a tool that can run, got ${tool?.name ?? tool}`);
  return tool.execute(args as never);
}
