/**
 * Boot phase — the agentic loop service (Phase 5 — M31 T4), the front-door
 * for the command palette's `complex_request` intent and for `copilot.ask`.
 */

import type {
  LoopCompleteFn,
  LoopMessage,
  LoopProviderCompletion,
  LoopProviderToolCall,
} from '@team-x/intelligence';
import {
  type StreamContentPart,
  type StreamMessage,
  type StreamUsage,
  type ToolSpec,
  buildProviderTools,
  streamAgent,
} from '@team-x/provider-router';
import { SYSTEM_COPILOT_ROLE_ID } from '@team-x/shared-types';

import { parseStringArray } from '../db/json-columns.js';
import { createAgenticLoopService } from '../services/agentic-loop-service.js';
import {
  type AgenticLoopService,
  budgetsFromAgenticSettings,
} from '../services/agentic-loop-types.js';
import { buildCopilotToolRegistry } from '../services/agentic-tools-copilot.js';
import { buildWriteSideTools } from '../services/agentic-tools-write.js';
import { createAgenticTools } from '../services/agentic-tools.js';
import type { EnhancedAiService } from '../services/enhanced-ai.js';
import {
  PLANNER_DEFAULTS,
  type WriteSideCompleteFn,
  type WriteSideOrchestrator,
  type WriteSideWorkloadProvider,
} from '../services/planner-tools/deps.js';
import type { RoleLoader } from '../services/role-loader.js';
import { createTestAgenticCompleteFn } from '../services/test-agentic-provider.js';
import { createTestToolsForEmployee } from '../services/test-agentic-tools.js';

import { calcCost } from './cost.js';
import type { GovernanceServices } from './governance-services.js';
import type { PlatformServices } from './platform-services.js';
import type { ProviderRouting } from './provider-routing.js';
import type { Repositories } from './repositories.js';
import { runtime } from './runtime-state.js';

export interface AgenticLoopDeps
  extends Pick<
      Repositories,
      | 'employeesRepo'
      | 'threadsRepo'
      | 'messagesRepo'
      | 'runsRepo'
      | 'projectsRepo'
      | 'meetingsRepo'
      | 'vaultRepo'
      | 'auditRepo'
      | 'copilotInsightsRepo'
      | 'settingsRepo'
    >,
    Pick<PlatformServices, 'testMode' | 'bus'>,
    Pick<GovernanceServices, 'ticketsRepo' | 'pendingDelegationsRepo' | 'budgetGovernanceService'>,
    Pick<ProviderRouting, 'resolveProvider'> {
  roleLoader: RoleLoader;
  enhancedAiService: EnhancedAiService | null;
}

/** Builds the agentic loop service, publishes it on `runtime`, and returns it. */
export function bootAgenticLoop(deps: AgenticLoopDeps): AgenticLoopService {
  const {
    employeesRepo,
    threadsRepo,
    messagesRepo,
    runsRepo,
    projectsRepo,
    meetingsRepo,
    vaultRepo,
    auditRepo,
    copilotInsightsRepo,
    settingsRepo,
    testMode,
    bus,
    ticketsRepo,
    pendingDelegationsRepo,
    budgetGovernanceService,
    resolveProvider,
    roleLoader,
    enhancedAiService,
  } = deps;

  // ---- Agentic loop service (Phase 5 — M31 T4) --------------------------
  //
  // Front-door for the command-palette `complex_request` intent. Built
  // AFTER the orchestrator (so the pause-gate observer can consult
  // `isCompanyPaused` on every provider completion) and BEFORE the
  // CommandService (so the handlers dispatch map can inject
  // `agenticLoopStart`). `buildTools` runs per invocation — every
  // loop run gets a fresh, company-scoped tool set so stale company
  // bindings never bleed across concurrent runs.
  //
  // In test mode (`NODE_ENV === 'test'`), `resolveComplete` returns
  // `createTestAgenticCompleteFn()` — a deterministic canned
  // `LoopCompleteFn` mirroring the M30 `createTestClassifier` seam.
  // The production branch wraps `streamAgent` from the provider
  // router into the loop's non-streaming request/response shape by
  // accumulating delta chunks + end-of-stream usage. Budgets come from
  // Settings → Agentic Loop via `getBudgets` below.
  //
  // `humanUserId: 'user'` matches CommandService's default actorId —
  // keeps audit events and thread memberships consistent with the
  // Phase 1 single-user posture.
  runtime.agenticLoopServiceInstance = createAgenticLoopService({
    employeesRepo: {
      findSystemByRoleId: (cid, rid) => {
        const row = employeesRepo.findSystemByRoleId(cid, rid);
        return row ? { id: row.id } : null;
      },
      // M32 T3 — explicit-employeeId path on AgenticLoopService.start().
      // Maps the production EmployeeRow shape onto AgenticLoopEmployeeLookup
      // so the loop can level-gate the write-side tool registry. Older
      // rows without an explicit `isSystem` flag default to false (M31
      // schema migration backfilled, but defending against legacy reads).
      getById: (id) => {
        const row = employeesRepo.getById(id);
        if (!row) return null;
        return {
          id: row.id,
          level: row.level,
          isSystem: row.isSystem ?? false,
          companyId: row.companyId,
        };
      },
    },
    threadsRepo: {
      // The agentic-loop service widens `kind` to `string` and
      // `memberKind` to `'user' | 'employee' | string` in its
      // structural contract so tests can hand-roll fakes without
      // pulling the full drizzle row types. At runtime the service
      // only ever passes the canonical Phase-1 values (`'dm'`,
      // `'user'`, `'employee'`), so narrowing at the boundary is
      // sound. The same pattern covers `messagesRepo.append` below.
      create: (input) =>
        threadsRepo.create({
          companyId: input.companyId,
          kind: input.kind as Parameters<typeof threadsRepo.create>[0]['kind'],
          subject: input.subject,
          createdBy: input.createdBy,
        }),
      addMember: (input) =>
        threadsRepo.addMember({
          threadId: input.threadId,
          memberId: input.memberId,
          memberKind: input.memberKind as Parameters<typeof threadsRepo.addMember>[0]['memberKind'],
          ...(input.roleInThread !== undefined ? { roleInThread: input.roleInThread } : {}),
        }),
    },
    messagesRepo: {
      append: (input) => messagesRepo.append(input),
    },
    runsRepo: {
      start: (input) => runsRepo.start(input),
      finish: (id, input) => runsRepo.finish(id, input),
    },
    budgetGovernance: budgetGovernanceService,
    bus,
    orchestrator: {
      // The `runtime.orchestrator` handle is nullable during the
      // brief window between early-crash + will-quit cleanup. Treat
      // "no orchestrator" as "not paused" so a mid-teardown run can
      // still settle cleanly rather than deadlocking on the gate.
      isCompanyPaused: (cid) => runtime.orchestrator?.isCompanyPaused(cid) ?? false,
    },
    buildTools: ({ companyId, employee }) => {
      // M33 T6 — resolve the actor's roleId once per run. The
      // `AgenticLoopEmployeeContext` surface is intentionally narrow
      // (id/level/isSystem) for M31/M32 compat; the roleId lookup
      // lives at the composition root where the repo is in scope.
      // Zero-cost for the common M31 case (system-agent) — one row
      // lookup per agentic-loop start, never per-tool-call.
      const actorRow = employeesRepo.getById(employee.id);
      const roleId = actorRow?.roleId ?? '';
      const employeeWithRole = { ...employee, roleId };

      if (testMode) {
        // The same set of tools with canned answers, for the E2E runs.
        return createTestToolsForEmployee({ companyId, employee: employeeWithRole });
      }

      // ─── Production composition (M32 T3 + M33 T6) ───────────────
      // Read-side tools are always exposed (every actor can query).
      const readSide = createAgenticTools({
        companyId,
        employeesRepo,
        ticketsRepo,
        projectsRepo,
        meetingsRepo,
        vaultRepo,
        auditRepo,
      });

      // M33 T6 — copilot branch. When the actor is the company's
      // `system-copilot` pseudo-employee, the registry is
      // `[...readSide, ...copilotTools]` — the M32 write-side set is
      // specifically carved out so the copilot never decomposes,
      // delegates, or reviews. The system-agent branch below stays
      // unchanged with its original M31 read-only + M32 write-side
      // tool set.
      if (roleId === SYSTEM_COPILOT_ROLE_ID) {
        const copilotTools = buildCopilotToolRegistry(
          { roleId },
          {
            companyId,
            copilotInsightsRepo: {
              listActive: (filter) => copilotInsightsRepo.listActive(filter),
            },
            // Enhanced AI grounding for copilot.ask; the tool is simply not
            // offered when retrieval is not configured.
            ...(enhancedAiService ? { knowledge: enhancedAiService } : {}),
          },
        );
        return [...readSide, ...copilotTools];
      }

      // Workload provider — every signal is a real repo lookup:
      // open-ticket count here, in-meeting and completion-history in the
      // Track 2 block below. All three degrade to conservative defaults
      // on a repo error rather than aborting the agentic loop, so an
      // emptier inbox still ranks higher, which is the load-balancing
      // intent.
      const workload: WriteSideWorkloadProvider = {
        openTicketCount: (eid) => {
          try {
            return ticketsRepo
              .listByCompany(companyId)
              .filter((t) => t.assigneeId === eid && t.status !== 'done').length;
          } catch {
            return 0;
          }
        },
        // Track 2 — wired workload signals (replaces M32 stubs that
        // returned `false` and `null` unconditionally and degraded the
        // delegation scoring function in `agentic-tools-write.ts`).
        //
        // `inMeeting`: a candidate is in-meeting iff the company has an
        // active meeting AND the candidate's id is in the meeting's
        // serialized attendees list. Active meetings pause turn dispatch
        // for those attendees, so delegating a ticket to them creates
        // ghost work; the planner should de-prioritize.
        //
        // `avgCompletionMs`: averaged ticket cycle time
        // (`closedAt - createdAt`) across all CLOSED tickets the
        // candidate was the assignee on. The planner clamps against
        // `pastPerformanceCeilingMs` (default 48h), so this signal
        // differentiates fast vs. slow closers within that window.
        // `subtaskType` is accepted for forward compatibility but
        // ignored in V1 — ticket labels do not yet carry a subtask-type
        // taxonomy that maps cleanly onto the planner's bucket. Future
        // refinement: filter by labels matching `subtaskType` when the
        // taxonomy stabilizes.
        //
        // Both implementations are wrapped in try/catch and degrade to
        // the conservative defaults (`false` / `null`) on repo errors —
        // the agentic loop must not abort over a workload signal hiccup.
        inMeeting: (employeeId) => {
          try {
            const active = meetingsRepo.getActive(companyId);
            return parseStringArray(active?.attendeesJson).includes(employeeId);
          } catch {
            return false;
          }
        },
        avgCompletionMs: (employeeId, _subtaskType) => {
          try {
            const closedAssigned = ticketsRepo
              .listByAssignee(employeeId)
              .filter((t) => t.closedAt !== null && t.closedAt > t.createdAt);
            if (closedAssigned.length === 0) return null;
            const total = closedAssigned.reduce(
              (sum, t) => sum + ((t.closedAt ?? 0) - t.createdAt),
              0,
            );
            return total / closedAssigned.length;
          } catch {
            return null;
          }
        },
      };

      const writeOrchestrator: WriteSideOrchestrator = {
        canResolveProvider: async (employeeId) => {
          const emp = employeesRepo.getById(employeeId);
          if (!emp) return false;
          try {
            await resolveProvider(emp);
            return true;
          } catch {
            return false;
          }
        },
      };

      // Provider seam for the write-side tools' inner LLM calls
      // (`decompose_project` for plan generation, `review_deliverable`
      // for the review summary). Resolves the actor's configured
      // provider+model on each invocation — the write-side tools fire
      // infrequently enough that re-resolving per call is cheaper
      // than caching across runs and dealing with stale provider
      // settings. Wraps `streamAgent` into the non-streaming
      // request/response shape `WriteSideCompleteFn` expects.
      const writeProviderComplete: WriteSideCompleteFn = async (req) => {
        const actorRow = employeesRepo.getById(employee.id);
        if (!actorRow) {
          throw new Error(
            `[agentic-loop] Write-side actor "${employee.id}" not found in employees repo.`,
          );
        }
        // The same runtime-profile-aware resolution every other model call uses
        // (one execution policy, audit P1-8): a runtime profile bound to this
        // employee applies here too, and Settings → Privacy is enforced once.
        const resolved = await resolveProvider(actorRow);
        let text = '';
        for await (const chunk of streamAgent({
          providerFactory: resolved.stream,
          system: req.system,
          messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
          signal: req.signal,
        })) {
          if (chunk.kind === 'delta') {
            text += chunk.delta;
          }
          // 'done' carries usage tallies — write-side `WriteSideCompleteFn`
          // doesn't surface usage upstream, so we discard them here. The
          // outer agentic loop's read-side telemetry covers the run-level
          // accounting; per-tool inner-call accounting lands in M33.
        }
        return { text };
      };

      const writeSide = buildWriteSideTools({
        companyId,
        actorId: employee.id,
        actorKind: 'employee',
        employeesRepo,
        ticketsRepo,
        projectsRepo,
        // C4 (audit 2026-05-07) — `delegate_subtask` writes here
        // instead of inserting tickets directly.
        pendingDelegationsRepo,
        bus,
        orchestrator: writeOrchestrator,
        providerComplete: writeProviderComplete,
        workload,
        roleLookup: roleLoader,
        getPlanner: () => ({ ...PLANNER_DEFAULTS, ...settingsRepo.getPlanner() }),
      });

      return [...readSide, ...writeSide];
    },
    resolveComplete: async ({ systemAgentId }) => {
      if (testMode) {
        // Canned path — no LLM, no keychain, no network. Matches
        // the `createTestClassifier` seam exactly so every E2E spec
        // can round-trip the agentic loop without external infra.
        return {
          complete: createTestAgenticCompleteFn(),
          provider: 'test-mode',
          model: 'test-mode-agent',
        };
      }
      // Production — resolve the system-agent's configured provider
      // + model via the standard factory, then wrap `streamAgent`
      // into a native-tool-use `LoopCompleteFn` (post-C2 migration,
      // audit 2026-05-07). For each `complete()` call:
      //
      //   1. Translate the loop's structured `LoopMessage[]` (which
      //      carries assistant tool-call parts and tool-result parts
      //      for the round-trip) into provider-router `StreamMessage[]`
      //      with structured content. The provider router turns
      //      these into the AI SDK's own message shape.
      //
      //   2. Convert the loop's tool descriptors (JSON Schema) into
      //      AI SDK tools via `buildProviderTools`, without `execute`:
      //      the SDK reports the calls and does not run them. The
      //      loop dispatches via its zod-validated registry so
      //      typed failure modes (invalid_args / timeout / threw) and
      //      the <observation> trust-fence stay in one place.
      //
      //   3. Drain the stream, accumulating text deltas, tool-call
      //      events, and the terminal usage record. Return both the
      //      text and the structured `toolCalls` to the loop.
      const emp = employeesRepo.getById(systemAgentId);
      if (!emp) {
        throw new Error(`[agentic-loop] system-agent employee ${systemAgentId} not found`);
      }
      // The same runtime-profile-aware resolution every other model call uses
      // (one execution policy, audit P1-8): a runtime profile bound to this
      // employee applies here too, and Settings → Privacy is enforced once.
      const resolved = await resolveProvider(emp);
      const { providerName, model, stream } = resolved;
      const complete: LoopCompleteFn = async ({ system, messages, tools, signal }) => {
        let text = '';
        let usage: StreamUsage = { promptTokens: 0, completionTokens: 0 };
        const collectedToolCalls: LoopProviderToolCall[] = [];

        // Translate structured LoopMessage[] → StreamMessage[].
        const streamMessages: StreamMessage[] = messages.map((m: LoopMessage) => {
          if (typeof m.content === 'string') {
            return { role: m.role, content: m.content } as StreamMessage;
          }
          // Structured assistant or tool message: pass its parts through.
          return {
            role: m.role,
            content: m.content as StreamContentPart[],
          } as StreamMessage;
        });

        const toolSpecs: ToolSpec[] = tools.map((td) => ({
          name: td.name,
          description: td.description,
          inputSchema: td.jsonSchema,
        }));
        const providerTools = toolSpecs.length > 0 ? buildProviderTools(toolSpecs) : undefined;

        for await (const chunk of streamAgent({
          providerFactory: stream,
          system,
          messages: streamMessages,
          tools: providerTools,
          // maxSteps:1 — the loop owns multi-turn iteration. The SDK
          // emits the model's first turn (text + tool-calls) and
          // stops; the loop dispatches and re-enters complete().
          maxSteps: 1,
          signal,
        })) {
          if (chunk.kind === 'delta') {
            text += chunk.delta;
          } else if (chunk.kind === 'tool-call') {
            collectedToolCalls.push({
              toolCallId: chunk.toolCallId,
              toolName: chunk.toolName,
              args: chunk.args,
            });
          } else if (chunk.kind === 'done') {
            usage = chunk.usage;
          }
          // tool-result events are not produced (no execute) — ignore.
        }

        const completion: LoopProviderCompletion = {
          text,
          toolCalls: collectedToolCalls,
          usage: { promptTokens: usage.promptTokens, completionTokens: usage.completionTokens },
          provider: providerName,
          model,
          costUsd: Number(calcCost({ provider: providerName, model, ...usage })),
        };
        return completion;
      };
      return { complete, provider: providerName, model };
    },
    // Settings → Agentic Loop (Max Steps / Max Tokens / Timeout), read at
    // each run start so a change applies to the next run. The UI's "Max
    // Steps" is a tool-turn count and maps to the loop's `maxIterations`;
    // see `budgetsFromAgenticSettings` for why it is not `maxSteps`.
    getBudgets: () => budgetsFromAgenticSettings(settingsRepo.getAgentic()),
    humanUserId: 'user',
  });
  return runtime.agenticLoopServiceInstance;
}
