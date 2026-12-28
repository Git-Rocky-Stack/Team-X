/**
 * Records a command that ran: one `command.executed` event, and one history row when it was typed.
 * A failure here never fails the command.
 */

import type { IntentName } from '@team-x/intelligence';
import type { CommandExecutedPayload } from '@team-x/shared-types';

import { parseRecord } from '../db/json-columns.js';

import {
  COMMAND_HISTORY_CAP,
  type CommandHistoryEntry,
  type CommandServiceDeps,
} from './command-types.js';

interface WriteHistoryArgs {
  deps: CommandServiceDeps;
  newId: () => string;
  now: () => Date;
  companyId: string;
  actorId: string;
  rawText: string;
  intent: IntentName;
  entities: Record<string, string>;
  outcome: 'ok' | 'error';
  resultId?: string | number;
  durationMs: number;
  logger: { error: (m: string, e: unknown) => void };
  /**
   * Agentic-loop cross-refs (M31 T4). Only populated for the
   * `complex_request` intent; every other intent leaves these
   * undefined. Propagated into `CommandExecutedPayload` so the Audit
   * view can deep-link palette invocations to their Copilot threads.
   */
  runId?: string;
  threadId?: string;
}

/**
 * Whether a person typed this command and can recall it. A button press has no text, and a task that
 * the Copilot wrote would come back as the person's own, without the question it always gets.
 */
function wasTyped(command: { actorId: string; text: string }): boolean {
  return command.actorId !== 'copilot' && command.text.trim().length > 0;
}

/** The latest commands that were typed. Older versions also stored others. */
export function recentCommands(
  deps: CommandServiceDeps,
  companyId: string,
  limit: number,
): CommandHistoryEntry[] {
  return deps.historyRepo
    .recent(companyId, COMMAND_HISTORY_CAP)
    .filter(wasTyped)
    .slice(0, limit)
    .map(rowToEntry);
}

export async function writeHistoryAndEvent(args: WriteHistoryArgs): Promise<void> {
  const { deps, newId, now, logger } = args;
  const id = newId();
  const executedAt = now().toISOString();
  const resultIdStr = args.resultId === undefined ? null : String(args.resultId);

  // 1. Persist row (best-effort — a DB failure must not flip a
  //    successful execute into an error for the user).
  try {
    // Twenty others would push out everything that was typed.
    if (wasTyped({ actorId: args.actorId, text: args.rawText })) {
      deps.historyRepo.append({
        id,
        companyId: args.companyId,
        actorId: args.actorId,
        text: args.rawText,
        intent: args.intent,
        entitiesJson: JSON.stringify(args.entities ?? {}),
        executedAt,
        outcome: args.outcome,
        resultId: resultIdStr,
      });
      deps.historyRepo.trim(args.companyId, COMMAND_HISTORY_CAP);
    }
  } catch (err) {
    logger.error('history persist failed', err);
  }

  // 2. Emit event. The event bus itself isolates listener exceptions
  //    (M29 learning), but the initial `emit` call may still throw on
  //    a DB write failure — wrap it so the command flow stays intact.
  try {
    const payload: CommandExecutedPayload = {
      companyId: args.companyId,
      actorId: args.actorId,
      intent: args.intent,
      entities: args.entities ?? {},
      rawText: args.rawText,
      outcome: args.outcome,
      resultId: args.resultId,
      durationMs: args.durationMs,
      // Exact-omit semantics — attaching `runId: undefined` would
      // break a strict JSON round-trip on the bus (undefined keys
      // serialize to `null`). Only emit when set.
      ...(args.runId !== undefined ? { runId: args.runId } : {}),
      ...(args.threadId !== undefined ? { threadId: args.threadId } : {}),
    };
    deps.bus.emit<CommandExecutedPayload>({
      type: 'command.executed',
      companyId: args.companyId,
      actorId: args.actorId,
      actorKind: 'user',
      payload,
    });
  } catch (err) {
    logger.error('command.executed emit failed', err);
  }
}

function rowToEntry(row: {
  id: string;
  companyId: string;
  actorId: string;
  text: string;
  intent: string;
  entitiesJson: string;
  executedAt: string;
  outcome: string;
  resultId: string | null;
}): CommandHistoryEntry {
  const stored = parseRecord(row.entitiesJson) ?? {};
  const entities = Object.fromEntries(Object.entries(stored).map(([k, v]) => [k, String(v)]));
  return {
    id: row.id,
    text: row.text,
    intent: row.intent as IntentName,
    entities,
    executedAt: row.executedAt,
    outcome: row.outcome === 'ok' ? 'ok' : 'error',
    resultId: row.resultId ?? undefined,
    companyId: row.companyId,
    actorId: row.actorId,
  };
}
