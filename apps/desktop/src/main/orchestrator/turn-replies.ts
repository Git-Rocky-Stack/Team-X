/**
 * What the person reads when a turn did not end with the model's own words: a
 * tool-only turn, a failed tool, an interrupted or shortened reply.
 */

export interface CompletedToolResult {
  toolCallId: string;
  toolName: string;
  result: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Longest text a tool may put into a reply. A tool can return megabytes, which
 * would go straight into the message row and the chat bubble. The marker shows
 * that something was cut; it comes on top of the limit, as in the agentic loop.
 */
export const MAX_TOOL_RESULT_REPLY_CHARS = 8000;
export const TOOL_RESULT_TRUNCATION_MARKER = '…[truncated]';

export function capToolResultString(
  value: string,
  max: number = MAX_TOOL_RESULT_REPLY_CHARS,
): {
  text: string;
  truncated: boolean;
} {
  if (value.length <= max) return { text: value, truncated: false };
  return {
    text: `${value.slice(0, Math.max(0, max))}${TOOL_RESULT_TRUNCATION_MARKER}`,
    truncated: true,
  };
}

function synthesizeToolOnlyReply(toolResults: CompletedToolResult[]): string | null {
  for (let i = toolResults.length - 1; i >= 0; i--) {
    const entry = toolResults[i];
    if (!entry || !isRecord(entry.result) || entry.result.success !== true) continue;

    if (typeof entry.result.message === 'string' && entry.result.message.trim().length > 0) {
      const capped = capToolResultString(entry.result.message.trim());
      if (capped.truncated) {
        console.warn(
          `[runAgent] H15: tool-result message from "${entry.toolName}" exceeded ` +
            `${MAX_TOOL_RESULT_REPLY_CHARS} chars; truncated for user-visible reply.`,
        );
      }
      return capped.text;
    }

    if (entry.toolName === 'send_message_to_colleague') {
      // The name comes from the tool as well, so it is capped like a message.
      const rawRecipient =
        typeof entry.result.recipientName === 'string' &&
        entry.result.recipientName.trim().length > 0
          ? entry.result.recipientName.trim()
          : 'the colleague';
      const cappedRecipient = capToolResultString(rawRecipient);
      if (cappedRecipient.truncated) {
        console.warn(
          `[runAgent] H15: tool-result recipientName from "${entry.toolName}" exceeded ` +
            `${MAX_TOOL_RESULT_REPLY_CHARS} chars; truncated for user-visible reply.`,
        );
      }
      return `I sent the message to ${cappedRecipient.text}.`;
    }
  }

  return null;
}

/** The last tool that failed and was not called again with success, or null. */
function findLastingFailure(toolResults: CompletedToolResult[]): CompletedToolResult | null {
  const repaired = new Set<string>();
  for (const entry of [...toolResults].reverse()) {
    if (!isRecord(entry.result)) continue;
    if (entry.result.success === false && !repaired.has(entry.toolName)) return entry;
    if (entry.result.success === true) repaired.add(entry.toolName);
  }
  return null;
}

const readableToolName = (toolName: string) => toolName.replace(/[_-]+/g, ' ');

function describeToolFailure({ toolName, result }: CompletedToolResult): string {
  const error = isRecord(result) && typeof result.error === 'string' ? result.error.trim() : '';
  const reason = error.length > 0 ? capToolResultString(error).text : 'It gave no reason.';
  return `I couldn't finish this. The tool "${readableToolName(toolName)}" failed: ${reason}`;
}

/** What a turn did before a limit stopped it, for a person who reads only the reason. */
export function describeToolsUsed(toolResults: CompletedToolResult[]): string | null {
  if (toolResults.length === 0) return null;
  const hasWorked = new Map<string, boolean>();
  for (const { toolName, result } of toolResults) {
    const didFail = isRecord(result) && result.success === false;
    hasWorked.set(toolName, hasWorked.get(toolName) || !didFail);
  }
  const names = [...hasWorked].map(
    ([toolName, worked]) => `${readableToolName(toolName)}${worked ? '' : ' (failed)'}`,
  );
  return `Before that, this turn had used these tools, and what they did stays: ${names.join(', ')}.`;
}

const CUT_SHORT_NOTE =
  "I couldn't finish that reply because it reached its length limit. Ask me to continue.";
const CUT_SHORT_WITHOUT_TEXT =
  "I couldn't complete that reply. It reached its length limit before any text was written. Try a smaller request.";
const NO_TEXT = "I couldn't complete that reply. Provider returned no assistant text.";

const withNote = (text: string, note: string) =>
  text.trim().length > 0 ? `${text.trimEnd()}\n\n${note}` : note;

export interface FinishedTurn {
  text: string;
  /** What the model wrote after its last tool result. */
  textAfterTools: string;
  toolResults: CompletedToolResult[];
  toolCallsCount: number;
  cutShort: boolean;
}

/** The reply to store. `error` is set when the turn produced nothing a person can use. */
export function composeReply(turn: FinishedTurn): { content: string; error: string | null } {
  const saidNothingSince = turn.textAfterTools.trim().length === 0;
  const failure = saidNothingSince ? findLastingFailure(turn.toolResults) : null;

  let reply = turn.text;
  if (failure) reply = withNote(reply, describeToolFailure(failure));
  if (reply.trim().length === 0) reply = synthesizeToolOnlyReply(turn.toolResults) ?? '';

  if (turn.cutShort) {
    return reply.length > 0
      ? { content: withNote(reply, CUT_SHORT_NOTE), error: null }
      : {
          content: CUT_SHORT_WITHOUT_TEXT,
          error: 'the reply reached its length limit before any text',
        };
  }
  if (reply.trim().length > 0) return { content: reply, error: null };
  // The tools ran, but the provider did not pass their results on.
  if (turn.toolCallsCount > 0) return { content: "Done. I've taken care of that.", error: null };
  return { content: NO_TEXT, error: 'provider stream completed without assistant text' };
}

/** Why a turn ended at the limit for all of it when its tools, and not the provider, took the time. */
export function describeTimeUp(toolsAtWork: readonly string[]): string {
  const names = [...new Set(toolsAtWork)].map((name) => `"${readableToolName(name)}"`);
  const running =
    names.length === 1
      ? `the tool ${names[0]} was still running.`
      : `these tools were still running: ${names.join(', ')}.`;
  return `The turn took longer than two minutes, and ${running}`;
}

/** The partial text of a reply that was broken off, and why it ends there. */
export function composeInterruptedReply(
  text: string,
  cause: 'stalled' | 'timed out' | 'app closed' | { toolsAtWork: readonly string[] },
): string {
  if (cause === 'app closed') {
    return withNote(text, 'The app closed before I finished this reply. Please ask again.');
  }
  if (typeof cause === 'object') {
    const why = describeTimeUp(cause.toolsAtWork);
    return text.trim().length > 0
      ? withNote(text, `I couldn't finish that reply. ${why}`)
      : `I couldn't complete that reply. ${why}`;
  }
  const reason = `because the provider ${cause}.`;
  return text.trim().length > 0
    ? withNote(text, `I couldn't finish that reply ${reason} Please retry.`)
    : `I couldn't complete that reply ${reason}`;
}
