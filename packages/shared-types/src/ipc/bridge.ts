/**
 * The high-level `window.teamx` bridge surface the preload exposes.
 * Split from ipc.ts by bounded context (audit 2026-10-07 P1-7).
 */
import type { TeamXApiOperations } from './bridge-operations.js';
import type { TeamXApiWorkspace } from './bridge-workspace.js';

// ---------------------------------------------------------------------------
// High-level bridge surface — what the renderer sees as `window.teamx`
// ---------------------------------------------------------------------------

/**
 * The full `window.teamx` surface exposed by the preload bridge.
 *
 * Signature philosophy: prefer positional args where there is exactly
 * ONE obvious parameter (`employees.list(companyId)`,
 * `chat.list(threadId)`) and an object literal where more than one
 * field is in play (`chat.send(req)`). This mirrors how the renderer's
 * React hooks consume each method and keeps call sites self-documenting
 * without forcing the caller to remember positional order.
 */
export interface TeamXApi extends TeamXApiWorkspace, TeamXApiOperations {}

/**
 * Sentinel value the renderer passes as `threadId` to
 * `chat.send` to request the user↔employee DM thread be looked up or
 * created on the fly. Exported from shared-types so both the preload
 * and the renderer reference the same string constant.
 */
export const AUTO_THREAD_ID = 'auto';
