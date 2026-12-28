import type { ToolSpec } from '@team-x/provider-router';

import type { ToolCapability } from '../../services/tool-permissions.js';

export interface ToolCallOptions {
  /** Aborts when the run is stopped or runs out of time. The AI SDK passes it. */
  abortSignal?: AbortSignal;
}

/** A built-in tool that acts on this machine or the network, with what it needs permission for. */
export interface ExecutionTool<Args> extends Omit<ToolSpec, 'execute'> {
  /** Everything a call can turn out to need. It is offered when one of these is allowed. */
  capabilities: readonly ToolCapability[];
  /** What this call needs. */
  capabilityFor: (args: Args) => ToolCapability;
  execute: (args: Args, options: ToolCallOptions) => Promise<unknown>;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
