/**
 * Provider-agnostic streaming primitive used by the orchestrator.
 *
 * A `ProviderStreamFn` is anything that can take a system prompt + chat
 * history and yield tokens (then a final usage record). Concrete adapters for
 * Anthropic, Ollama, OpenAI etc. live under `./adapters/` and conform to this
 * type. Tests can pass a fake `ProviderStreamFn` to exercise consumer code
 * (the orchestrator) without making real network calls.
 */

export type StreamRole = 'system' | 'user' | 'assistant' | 'tool';

/**
 * Part of a structured message. Most callers send plain strings; the agentic
 * loop runs tools itself and sends back the calls and results it kept.
 */
export type StreamContentPart =
  | { type: 'text'; text: string }
  | {
      type: 'tool-call';
      toolCallId: string;
      toolName: string;
      args: Record<string, unknown>;
    }
  | {
      type: 'tool-result';
      toolCallId: string;
      toolName: string;
      result: unknown;
    };

export interface StreamMessage {
  role: StreamRole;
  content: string | StreamContentPart[];
}

/** The token counts of one request to a model. */
export interface RequestUsage {
  /** Input billed at the full rate: neither read from nor written to a cache. */
  promptTokens: number;
  completionTokens: number;
  /** Input read from the provider's cache. Absent when it reports none. */
  cachedInputTokens?: number;
  /** Input written to the provider's cache. Absent when it reports none. */
  cacheWriteTokens?: number;
  /** What the provider or runtime says it charged, in USD; 0 is a charge too. Most report none. */
  costUsd?: number;
}

/**
 * Token counts for the whole turn, all of its tool rounds included. The charge
 * is left out when one of its requests has none, so it is never only a part.
 */
export interface StreamUsage extends RequestUsage {
  /** Each request on its own, when there were several: long prompts can cost more per token. */
  requests?: RequestUsage[];
}

// ---------------------------------------------------------------------------
// Tool-call types
// ---------------------------------------------------------------------------

export interface StreamToolCall {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
}

export interface StreamToolResult {
  toolCallId: string;
  toolName: string;
  result: unknown;
}

// ---------------------------------------------------------------------------
// Stream chunk union
// ---------------------------------------------------------------------------

export type StreamChunk =
  | { kind: 'delta'; delta: string }
  /** What a model thinks before it answers. Billed like the answer, and not shown. */
  | { kind: 'thinking'; delta: string }
  /** One request of the turn has ended. `done` counts it as well. Null when nobody counted it. */
  | { kind: 'request'; usage: RequestUsage | null }
  | { kind: 'done'; usage: StreamUsage; cutShort?: true }
  | { kind: 'tool-call'; toolCallId: string; toolName: string; args: Record<string, unknown> }
  | { kind: 'tool-result'; toolCallId: string; toolName: string; result: unknown };

// ---------------------------------------------------------------------------
// Provider stream contract
// ---------------------------------------------------------------------------

/**
 * Raw event shape yielded by provider adapters. Each field is optional;
 * the adapter sets whichever fields apply to the current event.
 */
export interface ProviderStreamEvent {
  delta?: string;
  thinking?: string;
  /**
   * What a request used, as soon as it has ended: a turn that fails or is
   * stopped later has no `done`, and is still charged for it. Null when the
   * provider left the counts out: `usage` then has zeros that mean nothing.
   */
  request?: RequestUsage | null;
  done?: boolean;
  usage?: StreamUsage;
  /** The model ran into its output limit, so the reply stops part way. */
  cutShort?: true;
  toolCall?: StreamToolCall;
  toolResult?: StreamToolResult;
}

/**
 * Opens a streaming turn. Adapters close over the key and model.
 *
 * The stream ends with one `done` event. A provider error throws, and an
 * aborted signal throws its reason, so a turn that did not finish never looks
 * like one that did. A tool that throws arrives as a tool result
 * `{ success: false, error }`, and the model goes on from there.
 *
 * `tools` comes from `buildProviderTools`; it is untyped here to keep the AI
 * SDK out of this module.
 */
export type ProviderStreamFn = (args: {
  system: string;
  messages: StreamMessage[];
  tools?: Record<string, unknown>;
  maxSteps?: number;
  signal?: AbortSignal;
  runId?: string | null;
  threadId?: string | null;
  companyId?: string | null;
  employeeId?: string | null;
  currentTicketId?: string | null;
}) => AsyncGenerator<ProviderStreamEvent>;

export interface StreamAgentArgs {
  providerFactory: ProviderStreamFn;
  system: string;
  messages: StreamMessage[];
  tools?: Record<string, unknown>;
  maxSteps?: number;
  signal?: AbortSignal;
  runId?: string | null;
  threadId?: string | null;
  companyId?: string | null;
  employeeId?: string | null;
  currentTicketId?: string | null;
}

/**
 * Adapts a low-level provider stream into a normalized {kind, ...} chunk
 * stream that the orchestrator and the dashboard event bus consume directly.
 */
export async function* streamAgent(args: StreamAgentArgs): AsyncGenerator<StreamChunk> {
  for await (const evt of args.providerFactory({
    system: args.system,
    messages: args.messages,
    tools: args.tools,
    maxSteps: args.maxSteps,
    signal: args.signal,
    runId: args.runId ?? null,
    threadId: args.threadId ?? null,
    companyId: args.companyId ?? null,
    employeeId: args.employeeId ?? null,
    currentTicketId: args.currentTicketId ?? null,
  })) {
    if (evt.toolCall) {
      yield {
        kind: 'tool-call',
        toolCallId: evt.toolCall.toolCallId,
        toolName: evt.toolCall.toolName,
        args: evt.toolCall.args,
      };
    }
    if (evt.toolResult) {
      yield {
        kind: 'tool-result',
        toolCallId: evt.toolResult.toolCallId,
        toolName: evt.toolResult.toolName,
        result: evt.toolResult.result,
      };
    }
    if (evt.thinking !== undefined) {
      yield { kind: 'thinking', delta: evt.thinking };
    }
    if (evt.delta !== undefined) {
      yield { kind: 'delta', delta: evt.delta };
    }
    if (evt.request !== undefined) {
      yield { kind: 'request', usage: evt.request };
    }
    if (evt.done && evt.usage) {
      yield { kind: 'done', usage: evt.usage, ...(evt.cutShort ? { cutShort: true } : {}) };
    }
  }
}
