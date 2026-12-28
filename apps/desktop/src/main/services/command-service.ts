/**
 * CommandService — main-process front-door for the Cmd+K command
 * palette's `command.parse` + `command.execute` IPC channels.
 *
 * Pipeline:
 *   parse():   classifier -> resolver -> slot filler -> FillResult
 *              Returns a ParseResult the renderer can drive a UI with:
 *              either a ready-to-fire intent, or a clarification prompt
 *              (missing slot / ambiguous resolve), or a confirmation
 *              prompt (destructive intent).
 *   execute(): intent + entities -> dispatch table -> existing IPC
 *              handler -> history row + `command.executed` event.
 *              Enforces the destructive-confirmation gate at the very
 *              top of the method — no handler is reached until the
 *              caller has passed `confirmed: true` for a destructive
 *              intent.
 *
 * Architectural invariants honored (CLAUDE.md §"Architectural invariants"):
 *   #1  Renderer is pure view — this service lives in main.
 *   #2  Orchestrator is the only scheduler — we call existing IPC
 *       handlers that have already been authored to enqueue work
 *       through the orchestrator. We do NOT reach around into the
 *       orchestrator or its repos.
 *   #4  Storage is SQLite — `command_history` table + filesystem-
 *       immutable audit events. No blobs in the row.
 *   #6  Events table is append-only — every successful or failed
 *       execute writes one `command.executed` event via the bus.
 *       Listener exceptions are swallowed by the bus (M29 learning),
 *       and the bus emit itself is wrapped in try/catch here too so
 *       a DB write failure on the audit row never fails the user's
 *       command.
 */

import {
  DESTRUCTIVE_INTENTS,
  INTENT_NAMES,
  type IntentName,
  type IntentResult,
  type ResolvedEntity,
  extractEntityId,
  optionsFor,
  tellApart,
} from '@team-x/intelligence';
import { nanoid } from 'nanoid';

import {
  dispatch,
  meetingChair,
  missingRequiredEntity,
  ticketPriority,
} from './command-dispatch.js';
import { rowToEntry, writeHistoryAndEvent } from './command-history.js';
import {
  confirmationSummary,
  lookUpNames,
  namesFromResolved,
  readySummary,
  withTitle,
} from './command-summaries.js';
import {
  COMMAND_HISTORY_CAP,
  type CommandHistoryEntry,
  type CommandService,
  type CommandServiceDeps,
  type ExecuteResult,
  type ParseResult,
  type PendingParse,
  type SuggestItem,
} from './command-types.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// `DESTRUCTIVE_INTENTS` (imported from `@team-x/intelligence`) is the canonical
// destructive set used here for the `confirmed: true` gate at `execute()`.
// Same set drives `slot-filler.ts:needs_confirmation` routing and the H7
// elevated confidence threshold in `intent-classifier.ts:finalize()`.
// De-duplicated as part of audit 2026-05-07 H7 — single source of truth.

/**
 * Keyword pattern for write-side agentic requests (M32 T5).
 *
 * When the NLU classifies `complex_request`, the raw user text is
 * tested against this pattern. A match means the agentic loop will
 * likely invoke write-side tools (decompose_project, delegate_subtask,
 * review_deliverable), so a confirmation gate fires first.
 *
 * Exported for unit-test access.
 */
const WRITE_SIDE_KEYWORDS =
  /\b(decompos|break\s+down|split\s+into|delegat|assign\s+\w*\s*ticket|create\s+ticket|review\s+deliverable|plan\s+task|file\s+ticket)/i;

export function isWriteSideRequest(rawText: string): boolean {
  return WRITE_SIDE_KEYWORDS.test(rawText);
}

function buildWriteSideSummary(rawText: string): string {
  const truncated = rawText.length > 120 ? `${rawText.slice(0, 120)}...` : rawText;
  return `This request may create tickets, delegate tasks, or modify project state. The agentic loop will run write-side tools to fulfill: "${truncated}"`;
}

/** Texts a command keeps although it can do without them. The slot filler returns only what is required. */
const OPTIONAL_TEXTS: Partial<Record<IntentName, readonly string[]>> = {
  create_ticket: ['description', 'priority'],
  create_project: ['description'],
  create_goal: ['description'],
};

const EMPLOYEE_QUERY_KEYS = ['employeeQuery', 'managerQuery', 'assigneeQuery'] as const;

interface OptionalEntityResolutionSpec {
  queryKey: string;
  entityKey: string;
  prompt: string;
}

/** All of these name an employee; the prompts for one that is not found say so. */
const OPTIONAL_ENTITY_RESOLUTIONS: Partial<
  Record<IntentName, readonly OptionalEntityResolutionSpec[]>
> = {
  hire_employee: [
    {
      queryKey: 'managerQuery',
      entityKey: 'managerId',
      prompt: 'Which manager should they report to?',
    },
  ],
  create_ticket: [
    {
      queryKey: 'assigneeQuery',
      entityKey: 'assigneeId',
      prompt: 'Which employee should own the ticket?',
    },
  ],
};

/**
 * Static suggestion list — M30 ships a fixed palette. M31 can extend
 * this with context-aware suggestions from the RAG service.
 *
 * Ordered by frequency-of-use prior (gut-feel — tune later from
 * telemetry). Each entry is prefix-matched case-insensitively in
 * `suggest()` so typing "hire" or "hi" both surface the hire tip.
 */
const SUGGESTIONS: readonly SuggestItem[] = Object.freeze([
  { text: 'Hire a senior backend engineer', intent: 'hire_employee' },
  { text: 'Fire an employee', intent: 'fire_employee' },
  { text: 'Promote someone to lead', intent: 'promote_employee' },
  { text: 'File a bug ticket', intent: 'create_ticket' },
  { text: 'Assign the last ticket', intent: 'assign_ticket' },
  { text: 'Close ticket "Title"', intent: 'close_ticket' },
  { text: 'Reopen a ticket', intent: 'reopen_ticket' },
  { text: 'Start a project', intent: 'create_project' },
  { text: 'Set a goal', intent: 'create_goal' },
  { text: 'Call an all-hands meeting', intent: 'call_meeting' },
  { text: 'End the current meeting', intent: 'end_meeting' },
  { text: 'What is everyone working on?', intent: 'check_status' },
  { text: 'Show me the cost breakdown', intent: 'show_view' },
  { text: 'Search the vault for API spec', intent: 'search_vault' },
]);

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createCommandService(deps: CommandServiceDeps): CommandService {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => nanoid());
  const logger = deps.logger ?? {
    error: (msg, err) => console.error('[command-service]', msg, err),
    info: (msg, ...args) => console.log('[command-service]', msg, ...args),
  };
  let stopped = false;

  return {
    async parse(text, { chosenIds = [], ...context }): Promise<ParseResult> {
      const trimmed = text.trim();
      const pendingBase = (intent: IntentName, entities: Record<string, string>): PendingParse => ({
        intent,
        entities,
        rawText: text,
        classifiedAt: now().toISOString(),
      });

      if (trimmed.length === 0) {
        return {
          kind: 'needs_clarification',
          missing: 'text',
          prompt: 'What would you like to do?',
          pending: pendingBase('complex_request', {}),
        };
      }

      let intentResult: IntentResult;
      try {
        intentResult = await deps.classifier.classify(text, context);
      } catch (err) {
        logger.error('classifier failed', err);
        // Fall back to conversational — matches the T1 classifier's
        // documented retry-then-fallback contract; keeps parse never-throw.
        intentResult = {
          intent: 'complex_request',
          entities: {},
          confidence: 0,
          missingSlots: [],
          rawText: text,
        };
      }

      const normalizedIntentResult: IntentResult = {
        ...intentResult,
        entities: normalizeIntentEntities(intentResult.intent, intentResult.entities),
      };

      // Complex request: skip resolver + slot filler. CommandService.execute
      // starts an agentic-loop run (`agenticLoopStart`) with the raw text.
      if (normalizedIntentResult.intent === 'complex_request') {
        return {
          kind: 'ready',
          intent: 'complex_request',
          entities: { ...normalizedIntentResult.entities },
          summary: 'Delegate to the Copilot Agent',
        };
      }

      // Resolve any structured-entity queries before handing off to the
      // slot filler. We only invoke the resolver for slots that actually
      // have a query string present — resolvers are async and potentially
      // hit SQLite / FTS5 / role-pack scans.
      const resolved: Record<string, ResolvedEntity<unknown>> = {};
      const companyId = context.companyId;
      const ec = normalizedIntentResult.entities;

      for (const employeeKey of EMPLOYEE_QUERY_KEYS) {
        const query = ec[employeeKey];
        if (typeof query === 'string' && query.trim().length > 0) {
          resolved[employeeKey] = await safe(() => deps.resolver.resolveEmployee(query, companyId));
        }
      }
      const ticketQuery = ec.ticketQuery;
      if (typeof ticketQuery === 'string' && ticketQuery.trim().length > 0) {
        resolved.ticketQuery = await safe(() =>
          deps.resolver.resolveTicket(ticketQuery, companyId),
        );
      }
      const roleQuery = ec.roleQuery;
      if (typeof roleQuery === 'string' && roleQuery.trim().length > 0) {
        resolved.roleQuery = await safe(() => deps.resolver.resolveRole(roleQuery));
      }
      // `newRoleQuery` is aliased to `newLevel` by the slot filler —
      // resolve it through the role resolver because the T1 classifier
      // emits a role name ("lead") that must map to a level enum.
      const newRoleQuery = ec.newRoleQuery;
      if (typeof newRoleQuery === 'string' && newRoleQuery.trim().length > 0) {
        resolved.newRoleQuery = await safe(() => deps.resolver.resolveRole(newRoleQuery));
      }
      const meetingQuery = ec.meetingQuery;
      if (typeof meetingQuery === 'string' && meetingQuery.trim().length > 0) {
        resolved.meetingQuery = withTitle(
          await safe(() => deps.resolver.resolveMeeting(meetingQuery, companyId)),
        );
      } else if (normalizedIntentResult.intent === 'end_meeting') {
        resolved.meetingQuery = withTitle(
          await safe(() => deps.resolver.resolveActiveMeeting(companyId)),
        );
      }

      settleChoices(resolved, chosenIds);
      const fillResult = deps.slotFiller.fill(normalizedIntentResult, resolved);
      const pending = pendingBase(
        normalizedIntentResult.intent,
        flattenPartial(normalizedIntentResult.entities),
      );

      switch (fillResult.kind) {
        case 'ready': {
          const optionalResolution = applyOptionalEntityResolutions({
            intent: fillResult.intent,
            entities: normalizedIntentResult.entities,
            baseEntities: fillResult.entities,
            resolved,
          });
          if (optionalResolution.kind === 'needs_clarification') {
            return { ...optionalResolution, pending };
          }
          let { entities } = optionalResolution;
          let names = namesFromResolved(resolved);
          if (fillResult.intent === 'call_meeting') {
            // The id goes with the command, so whoever the reading names is who attends.
            const chair = meetingChair(await deps.handlers.employeesList({ companyId }));
            if (chair) {
              entities = { ...entities, chairId: chair.id };
              const chosen = { employeeId: chair.id };
              names = await lookUpNames(companyId, chosen, deps.handlers, deps.resolver);
            }
          }
          return {
            kind: 'ready',
            intent: fillResult.intent,
            entities,
            summary: readySummary(fillResult.intent, entities, names),
          };
        }
        case 'needs_clarification':
          return { ...fillResult, pending };
        case 'needs_confirmation': {
          const optionalResolution = applyOptionalEntityResolutions({
            intent: fillResult.intent,
            entities: normalizedIntentResult.entities,
            baseEntities: fillResult.entities,
            resolved,
          });
          if (optionalResolution.kind === 'needs_clarification') {
            return { ...optionalResolution, pending };
          }
          return {
            kind: 'needs_confirmation',
            intent: fillResult.intent,
            entities: optionalResolution.entities,
            summary: fillResult.summary,
            pending,
          };
        }
        default: {
          const _exhaustive: never = fillResult;
          throw new Error(`unreachable fill result: ${String(_exhaustive)}`);
        }
      }
    },

    async execute(req): Promise<ExecuteResult> {
      const startedAt = Date.now();
      const actorId = req.actorId?.trim() || 'user';
      const rawText = req.rawText ?? '';

      // Gate 1 — intent must be a known value. Defense in depth against
      // renderer-side type drift or a malicious preload. We match exact
      // strings rather than trusting TypeScript's narrowing.
      if (!INTENT_NAMES.includes(req.intent as IntentName)) {
        return {
          kind: 'error',
          code: 'unknown_intent',
          message: `unknown intent: ${String(req.intent)}`,
        };
      }

      // Looked up before anything runs: someone who was just fired is no longer in the list.
      const names = await lookUpNames(req.companyId, req.entities, deps.handlers, deps.resolver);

      // Gate 2 — destructive intents require explicit confirm.
      if (DESTRUCTIVE_INTENTS.has(req.intent) && req.confirmed !== true) {
        return {
          kind: 'needs_confirmation',
          gateKind: 'destructive',
          summary: confirmationSummary(req.intent, req.entities, names),
        };
      }

      // Gate 2.5 — write-side agentic runs require confirmation (M32 T5).
      // complex_request with write-side keywords (decompose, delegate,
      // create tickets, review) gets a confirmation gate before the loop
      // dispatches. skipConfirmation is an M33 Copilot escape hatch.
      // A task the Copilot suggested always asks: a model wrote it, and
      // the keywords miss "create a ticket".
      if (
        req.intent === 'complex_request' &&
        req.confirmed !== true &&
        req.skipConfirmation !== true &&
        (actorId === 'copilot' || isWriteSideRequest(rawText))
      ) {
        return {
          kind: 'needs_confirmation',
          gateKind: 'write-side',
          summary: buildWriteSideSummary(rawText),
        };
      }

      // Gate 3 — required-entity presence. We re-check here (the slot
      // filler already did on `parse`) because the renderer may call
      // execute with a hand-assembled entity map that skipped parse.
      const missing = missingRequiredEntity(req.intent, req.entities);
      if (missing !== null) {
        return {
          kind: 'error',
          code: 'missing_entity',
          message: `missing required entity: ${missing}`,
        };
      }

      // Dispatch. Every branch is try/catch'd so a handler throw
      // cannot escape CommandService — we always return a typed
      // ExecuteResult AND emit `command.executed` for the audit
      // trail, even on error.
      let resultId: string | number | undefined;
      let summary: string;
      // Agentic-loop cross-refs — only the `complex_request` branch
      // populates these (M31 T4). Kept in local scope so the error
      // path naturally leaves them undefined in the audit payload.
      let runId: string | undefined;
      let threadId: string | undefined;
      try {
        const dispatched = await dispatch(req, deps.handlers, names);
        resultId = dispatched.resultId;
        summary = dispatched.summary;
        runId = dispatched.runId;
        threadId = dispatched.threadId;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error(`dispatch failed for ${req.intent}`, err);
        await writeHistoryAndEvent({
          deps,
          newId,
          now,
          companyId: req.companyId,
          actorId,
          rawText,
          intent: req.intent,
          entities: req.entities,
          outcome: 'error',
          resultId: undefined,
          durationMs: Date.now() - startedAt,
          logger,
        });
        return {
          kind: 'error',
          code: 'handler_error',
          message,
        };
      }

      // Success path — record, trim, emit, return.
      await writeHistoryAndEvent({
        deps,
        newId,
        now,
        companyId: req.companyId,
        actorId,
        rawText,
        intent: req.intent,
        entities: req.entities,
        outcome: 'ok',
        resultId,
        durationMs: Date.now() - startedAt,
        logger,
        runId,
        threadId,
      });

      return {
        kind: 'ok',
        intent: req.intent,
        resultId,
        summary,
        // Only attach the agentic cross-refs when the dispatcher
        // actually produced them — keeps the event payload and the
        // ExecuteResult shape minimal for non-agentic intents so
        // downstream JSON / structural checks don't widen for no
        // reason.
        ...(runId !== undefined ? { runId } : {}),
        ...(threadId !== undefined ? { threadId } : {}),
      };
    },

    async history(limit?: number, companyId?: string): Promise<CommandHistoryEntry[]> {
      const cid = companyId ?? deps.defaultCompanyId;
      if (!cid) return [];
      const effectiveLimit = limit ?? COMMAND_HISTORY_CAP;
      const rows = deps.historyRepo.recent(cid, Math.min(effectiveLimit, COMMAND_HISTORY_CAP));
      return rows.map(rowToEntry);
    },

    async suggest(partial, _context): Promise<SuggestItem[]> {
      const needle = partial.trim().toLowerCase();
      if (needle.length === 0) return SUGGESTIONS.slice(0, 8);
      const matches = SUGGESTIONS.filter((s) => s.text.toLowerCase().includes(needle));
      return matches.length > 0 ? matches.slice(0, 8) : SUGGESTIONS.slice(0, 8);
    },

    stop(): void {
      if (stopped) return;
      stopped = true;
      // Nothing to flush today — `append` writes are synchronous and
      // the bus emit fire-and-forget is swallowed by the bus's listener
      // isolation. Hook reserved for M31's pending-request drain.
    },
  };
}

// ---------------------------------------------------------------------------
// Shape helpers
// ---------------------------------------------------------------------------

function normalizeIntentEntities(
  intent: IntentName,
  entities: Record<string, string>,
): Record<string, string> {
  const normalized = flattenPartial(entities);
  if (intent === 'assign_ticket' && !normalized.employeeQuery && normalized.assigneeQuery) {
    normalized.employeeQuery = normalized.assigneeQuery;
  }
  if (intent === 'create_ticket' && normalized.priority) {
    normalized.priority = ticketPriority(normalized.priority);
  }
  return normalized;
}

type OptionalEntityQuestion = Omit<
  Extract<ParseResult, { kind: 'needs_clarification' }>,
  'pending'
>;

/**
 * Takes the option already chosen for an ambiguous name. The id has to be one of the candidates the
 * name matches now, so a choice made for other words changes nothing.
 */
function settleChoices(
  resolved: Record<string, ResolvedEntity<unknown>>,
  chosenIds: readonly string[],
): void {
  for (const [key, entity] of Object.entries(resolved)) {
    if (entity.kind !== 'ambiguous') continue;
    const chosen = entity.candidates.findIndex((candidate) =>
      chosenIds.includes(extractEntityId(candidate)),
    );
    if (chosen === -1) continue;
    resolved[key] = {
      kind: 'unique',
      value: entity.candidates[chosen],
      detail: tellApart(entity.candidates)[chosen],
    };
  }
}

function applyOptionalEntityResolutions(args: {
  intent: IntentName;
  entities: Record<string, string>;
  baseEntities: Record<string, string>;
  resolved: Record<string, ResolvedEntity<unknown>>;
}): { kind: 'ok'; entities: Record<string, string> } | OptionalEntityQuestion {
  const specs = OPTIONAL_ENTITY_RESOLUTIONS[args.intent] ?? [];
  const entities = { ...args.baseEntities };

  for (const key of OPTIONAL_TEXTS[args.intent] ?? []) {
    const text = args.entities[key];
    if (text) entities[key] = text;
  }

  for (const spec of specs) {
    const raw = args.entities[spec.queryKey];
    if (typeof raw !== 'string' || raw.trim().length === 0) continue;

    const resolution = args.resolved[spec.queryKey];
    if (!resolution || resolution.kind === 'not_found') {
      return {
        kind: 'needs_clarification',
        missing: spec.entityKey,
        prompt: `I couldn't find an employee matching "${raw.trim()}". ${spec.prompt}`,
      };
    }
    if (resolution.kind === 'ambiguous') {
      return {
        kind: 'needs_clarification',
        missing: spec.entityKey,
        prompt: `Multiple matches for "${raw.trim()}". Which one?`,
        ...optionsFor(resolution.candidates),
        ambiguousWords: raw.trim(),
      };
    }

    entities[spec.entityKey] = extractEntityId(resolution.value);
  }

  return { kind: 'ok', entities };
}

/**
 * Flatten classifier entities to a `Record<string, string>`. The T1
 * classifier already emits strings, but defence-in-depth against a
 * provider that returns e.g. numbers: coerce to string, drop non-string
 * values cleanly so downstream callers never see undefined.
 */
function flattenPartial(entities: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(entities)) {
    if (typeof v === 'string' && v.trim().length > 0) out[k] = v;
  }
  return out;
}

/**
 * Wrap a resolver call — the resolver can throw on FTS5 errors or bad
 * regex input, and we must NOT leak that out of `parse`. On any throw
 * we downgrade to `not_found` so the slot filler emits a clean
 * clarification prompt rather than a 500.
 */
async function safe<T>(fn: () => Promise<ResolvedEntity<T>>): Promise<ResolvedEntity<T>> {
  try {
    return await fn();
  } catch {
    return { kind: 'not_found' };
  }
}
