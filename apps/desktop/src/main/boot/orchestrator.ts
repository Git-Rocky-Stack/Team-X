/**
 * Boot phase 5h — the role loader, the MCP tool resolver, and the
 * orchestrator itself, followed by the pauses and the queued turns of the
 * previous session, and the heartbeat that starts scheduled work.
 */

import { type ToolSpec, buildProviderTools } from '@team-x/provider-router';

import { userDataDir } from '../db/paths.js';
import { type Orchestrator, type ResolveTools, buildOrchestrator } from '../orchestrator/index.js';
import { buildChatActionTools } from '../services/chat-action-tools.js';
import { isProactiveEnabled } from '../services/proactive-switch.js';
import { type RoleLoader, createRoleLoader } from '../services/role-loader.js';
import { appendExecutionPolicy } from '../services/system-prompt.js';
import { createToolAccessResolver } from '../services/tool-access.js';
import { toolRefusal } from '../services/tool-permissions.js';

import { startCompanyPauses } from './company-pauses.js';
import { calcCost } from './cost.js';
import { recordEmployeeErrors } from './employee-errors.js';
import type { GovernanceServices } from './governance-services.js';
import { resolveRolePacksRoot } from './paths.js';
import type { PlatformServices } from './platform-services.js';
import type { ProviderRouting } from './provider-routing.js';
import { recoverQueuedTurns } from './queued-turns.js';
import type { RagAndContext } from './rag.js';
import type { Repositories } from './repositories.js';
import { runtime } from './runtime-state.js';

const HEARTBEAT_INTERVAL_MS = 60_000;

export function bootRoleLoader(deps: { isDev: boolean }): RoleLoader {
  const { isDev } = deps;

  // Role loader: turns (employee, company) into a rendered system prompt.
  // Preloaded eagerly so the cost of the role-pack scan is paid during
  // boot rather than on the first user message.
  //
  // Pack-signature verification mode is platform-aware:
  //   - production (packaged) builds → 'strict' refuses to load on tamper
  //   - dev builds                   → 'warn' logs but loads (so Rocky can
  //                                    edit role.md without re-signing on
  //                                    every save; sign before commit)
  //   - test mode                    → 'off' (E2E + unit tests build
  //                                    synthetic packs without sigs)
  const verifyMode: 'strict' | 'warn' | 'off' =
    process.env.NODE_ENV === 'test' ? 'off' : isDev ? 'warn' : 'strict';
  const roleLoader = createRoleLoader({
    rolePacksRoot: resolveRolePacksRoot(),
    verifyMode,
  });
  try {
    roleLoader.preload();
    console.log(`[role-loader] indexed ${roleLoader.size()} role(s)`);
  } catch (err) {
    // A missing role-packs directory is a wiring bug — surface it
    // loudly but do not crash the app. Chats will fail with a clear
    // error from the role loader on first send, which is the right
    // place for the user to learn about it.
    console.error('[role-loader] preload failed:', err);
  }
  return roleLoader;
}

export interface OrchestratorDeps
  extends Pick<
      Repositories,
      | 'authorityResolver'
      | 'employeesRepo'
      | 'messagesRepo'
      | 'runsRepo'
      | 'companiesRepo'
      | 'threadsRepo'
      | 'turnRequestsRepo'
      | 'scheduleItemsRepo'
      | 'runInTransaction'
      | 'meetingsRepo'
      | 'settingsRepo'
      | 'getMaxPrivacyTier'
    >,
    Pick<
      PlatformServices,
      | 'testMode'
      | 'mcpHost'
      | 'bus'
      | 'skillsService'
      | 'vaultService'
      | 'threadDigestService'
      | 'runCheckpointService'
    >,
    Pick<GovernanceServices, 'ticketsRepo' | 'runtimeProfilesService' | 'budgetGovernanceService'>,
    Pick<ProviderRouting, 'resolveProvider' | 'initialSlots' | 'initialProviderCaps'>,
    Pick<RagAndContext, 'contextAssemblerService' | 'contextPackerService'> {
  roleLoader: RoleLoader;
}

/** Builds the orchestrator, publishes it on `runtime`, and returns it. */
export function bootOrchestrator(deps: OrchestratorDeps): Orchestrator {
  const {
    authorityResolver,
    employeesRepo,
    messagesRepo,
    runsRepo,
    companiesRepo,
    threadsRepo,
    turnRequestsRepo,
    scheduleItemsRepo,
    runInTransaction,
    meetingsRepo,
    settingsRepo,
    getMaxPrivacyTier,
    testMode,
    mcpHost,
    bus,
    skillsService,
    vaultService,
    threadDigestService,
    runCheckpointService,
    ticketsRepo,
    runtimeProfilesService,
    budgetGovernanceService,
    resolveProvider,
    initialSlots,
    initialProviderCaps,
    contextAssemblerService,
    contextPackerService,
    roleLoader,
  } = deps;

  // Tool resolver: converts MCP tools into AI SDK tool objects with
  // execute callbacks routed through McpHost. Skipped in test mode
  // (no MCP servers, no tool calls).
  const resolveTools: ResolveTools | undefined = testMode
    ? undefined
    : async ({ employee, company, getRunId }) => {
        const mcpTools = mcpHost.listTools(company.id);
        const { toolsAllowed, toolsDenied } = authorityResolver.resolveEmployee(
          company.id,
          employee.id,
        );
        const specs: ToolSpec[] = [
          ...buildChatActionTools({
            companyId: company.id,
            actorId: employee.id,
            actorLevel: employee.level,
            employeesRepo,
            roleLookup: {
              listRoles: () => roleLoader.listRoles(),
            },
            bus,
          }),
        ];

        // Pre-filter at definition time so the model never sees tools it may not use.
        const serverNameOf = (toolName: string) => {
          const serverId = mcpHost.findServerForTool(toolName, company.id);
          return serverId ? mcpHost.getServer(serverId)?.name : undefined;
        };
        const allowedTools = mcpTools.filter(
          ({ name }) =>
            toolRefusal(
              { toolName: name, serverName: serverNameOf(name) },
              { allowed: toolsAllowed, denied: toolsDenied },
            ) === null,
        );
        specs.push(
          ...allowedTools.map((t) => ({
            name: t.name,
            description: t.description ?? '',
            inputSchema: (t.inputSchema ?? { type: 'object' }) as Record<string, unknown>,
            execute: async (args: Record<string, unknown>) => {
              const serverId = mcpHost.findServerForTool(t.name, company.id);
              if (!serverId) return { success: false, error: `No server offers ${t.name} now.` };

              const result = await mcpHost.callTool({
                companyId: company.id,
                serverId,
                toolName: t.name,
                toolArgs: args,
                runId: getRunId(),
                employeeId: employee.id,
                toolsAllowed,
                toolsDenied,
                isPathAllowed: (path) =>
                  authorityResolver.isPathAllowed(company.id, employee.id, path),
              });
              // Returned, not thrown: a tool that throws ends the turn before the model can read why.
              if (!result.success) {
                return { success: false, error: result.error ?? `Tool '${t.name}' failed` };
              }
              return result.output;
            },
          })),
        );
        if (specs.length === 0) return null;

        return {
          tools: buildProviderTools(specs),
          maxSteps: 5,
        };
      };

  runtime.orchestrator = buildOrchestrator({
    bus,
    messagesRepo,
    runsRepo,
    budgetGovernance: budgetGovernanceService,
    employeesRepo,
    companiesRepo,
    threadsRepo,
    ticketsRepo,
    scheduleItemsRepo,
    turnRequestsRepo,
    runInTransaction,
    calcCost,
    isProactiveEnabled: (id) => isProactiveEnabled({ settingsRepo, companiesRepo }, id),
    resolveSystemPrompt: async ({ employee, company }) => {
      const rolePrompt = await roleLoader.resolveSystemPrompt({ employee, company });
      const skillBundle = await skillsService.materializePromptBundle({
        companyId: company.id,
        employeeId: employee.id,
      });
      const prompt =
        skillBundle.trim().length > 0
          ? `${rolePrompt}\n\n## Installed Skills\n\n${skillBundle}`
          : rolePrompt;
      return appendExecutionPolicy(prompt);
    },
    resolveProvider,
    resolveTools,
    resolveExecutionWorkspace: ({ employee }) => {
      const profile = runtimeProfilesService.getProfileForEmployee(employee.id);
      if (!profile?.enabled) return null;
      return getRuntimeConfigString(profile.config, 'workingDirectory');
    },
    resolveToolAccess: createToolAccessResolver({ authorityResolver, getMaxPrivacyTier }),
    vaultService,
    contextAssemblerService,
    contextPackerService,
    threadDigestService,
    runCheckpointService,
    // Settings → Memory, read per turn so a change applies to the next
    // turn. These rows used to feed only the renderer's pack preview.
    getContextMemorySettings: () => {
      const memory = settingsRepo.getMemory();
      return {
        targetTokenBudget: memory.defaultTargetTokenBudget,
        recentTurnLimit: memory.recentTurnLimit,
      };
    },
    slots: initialSlots,
    providerCaps: initialProviderCaps,
    userDataDir: userDataDir(),
  });
  recordEmployeeErrors({ bus, employeesRepo });
  // Before any turn is queued, so a paused workspace holds what is recovered.
  runtime.companyPausesInstance = startCompanyPauses({
    companiesRepo,
    meetingsRepo,
    bus,
    orchestrator: runtime.orchestrator,
    budgets: budgetGovernanceService,
  });
  recoverQueuedTurns({ ...deps, orchestrator: runtime.orchestrator });
  runtime.heartbeatServiceInstance?.start(HEARTBEAT_INTERVAL_MS);
  return runtime.orchestrator;
}

function getRuntimeConfigString(
  config: Record<string, unknown> | null | undefined,
  key: string,
): string | null {
  const value = config?.[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}
