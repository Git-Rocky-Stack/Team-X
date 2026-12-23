/**
 * The Electron side of the IPC layer. `registerIpcHandlers` binds every
 * `ipcMain.handle` channel of the shared-types `IpcContract` to a handler
 * composed in `./handlers.ts`, and forwards each `DashboardEvent` from the
 * bus to every open window. Validation, repositories and row mapping live in
 * the handler modules, so they can be tested without Electron; what is here
 * is held in parity with the preload by `channel-parity.test.ts`.
 *
 * It returns the function that `app.will-quit` calls: it removes every
 * channel and detaches the forwarder, so a late call from a closing window
 * meets no stale handler. The forwarder skips destroyed windows and catches a
 * failing `send`, so one dead window cannot stop delivery to the others.
 */

import type { DashboardEvent } from '@team-x/shared-types';
import { BrowserWindow, ipcMain } from 'electron';

import type { EventBus } from '../orchestrator/event-bus.js';

import type { IpcHandlers } from './handlers.js';
import { LOCAL_GGUF_BENCHMARK_CHANNELS } from './local-gguf-benchmark-handlers.js';
import { LOCAL_GGUF_ENDPOINT_CHANNELS } from './local-gguf-endpoint-handlers.js';
import { LOCAL_GGUF_HF_CHANNELS } from './local-gguf-hf-handlers.js';
import { LOCAL_GGUF_LIBRARY_CHANNELS } from './local-gguf-library-handlers.js';
import { LOCAL_GGUF_RUNTIME_CHANNELS } from './local-gguf-runtime-handlers.js';
import { SYSTEM_DIALOG_CHANNELS } from './system-dialogs.js';

/**
 * The channels answered by `IpcHandlers`. The channel decides the handler:
 * `tickets.addComment` is `ticketsAddComment`. A channel without a handler of
 * that name does not compile.
 */
export const HANDLER_CHANNELS = [
  'companies.list',
  'companies.exportPackage',
  'companies.previewImportPackage',
  'companies.importPackage',
  'companies.listTemplates',
  'companies.installTemplate',
  'companies.archive',
  'companies.restore',
  'companies.create',
  'companies.update',
  'companies.delete',

  'roles.list',

  'employees.list',
  'employees.create',
  'employees.fire',
  'employees.update',
  'employees.promote',
  'employees.setManager',

  'operators.list',
  'operators.readiness',
  'operators.listInvites',
  'operators.createInvite',
  'operators.revokeInvite',
  'operators.acceptInvite',

  'cloud.getWorkspaceLink',
  'cloud.linkWorkspace',
  'cloud.unlinkWorkspace',
  'cloud.reconnectWorkspace',

  'runtimeProfiles.list',
  'runtimeProfiles.create',
  'runtimeProfiles.update',
  'runtimeProfiles.delete',
  'runtimeProfiles.bindEmployee',
  'runtimeProfiles.validate',

  'runtimeOperations.snapshot',

  'autonomyDoctor.run',

  'autonomyBenchmark.run',

  'agentImprovement.list',
  'agentImprovement.run',

  'routines.list',
  'routines.create',
  'routines.update',
  'routines.delete',
  'routines.listRuns',
  'routines.runNow',

  'budgets.listPolicies',
  'budgets.createPolicy',
  'budgets.updatePolicy',
  'budgets.deletePolicy',
  'budgets.listLedger',
  'budgets.getOverview',
  'budgets.listApprovals',

  'approvals.list',
  'approvals.review',

  'artifacts.list',

  'memory.getThreadDigest',
  'memory.listRunCheckpoints',
  'memory.packThreadContext',

  'schedule.list',
  'schedule.create',
  'schedule.update',
  'schedule.complete',
  'schedule.delete',

  'orgchart.get',

  'chat.send',
  'chat.list',
  'chat.stop',
  'chat.resolveThread',
  'chat.listThreads',

  'events.list',

  'mcp.list',
  'mcp.listTemplates',
  'mcp.toggle',
  'mcp.addServer',
  'mcp.installTemplate',
  'mcp.removeServer',
  'mcp.testConnection',

  'extensions.list',
  'extensions.installLocalSkill',
  'extensions.installGithubSkill',
  'extensions.removeSkill',
  'extensions.listSkillAssignments',
  'extensions.upsertSkillAssignment',
  'extensions.deleteSkillAssignment',

  'authority.list',
  'authority.listRequests',
  'authority.create',
  'authority.delete',
  'authority.reviewRequest',
  'authority.getEffective',

  'goals.create',
  'goals.update',
  'goals.list',
  'goals.get',
  'goals.delete',

  'projects.create',
  'projects.update',
  'projects.list',
  'projects.get',
  'projects.delete',
  'projects.linkTicket',
  'projects.unlinkTicket',

  'meetings.call',
  'meetings.end',
  'meetings.interject',
  'meetings.list',
  'meetings.get',

  'telemetry.companyStats',
  'telemetry.dailyUsage',
  'telemetry.employeeStats',
  'telemetry.recentRuns',
  'telemetry.costBreakdown',

  'settings.getRuntime',
  'settings.setRuntime',
  'settings.getPrivacy',
  'settings.setPrivacy',
  'settings.getConcurrency',
  'settings.setConcurrency',
  'settings.getExtensions',
  'settings.setExtensions',
  'settings.getMemory',
  'settings.setMemory',
  'settings.getRagConfig',
  'settings.setRagConfig',
  'settings.getEnhancedAiConfig',
  'settings.setEnhancedAiConfig',
  'settings.getAgentic',
  'settings.setAgentic',
  'settings.getPlanner',
  'settings.setPlanner',
  'settings.getCopilot',
  'settings.setCopilot',
  'settings.getCopilotWeights',
  'settings.setCopilotWeights',
  'settings.getProactive',
  'settings.setProactive',

  'providers.list',
  'providers.add',
  'providers.update',
  'providers.remove',
  'providers.testConnection',
  'providers.listModels',

  'proactive.setEnabled',
  'proactive.decomposeGoal',
  'proactive.scanForWork',
  'proactive.getState',

  'tickets.create',
  'tickets.update',
  'tickets.assign',
  'tickets.addParticipant',
  'tickets.removeParticipant',
  'tickets.close',
  'tickets.reopen',
  'tickets.addComment',
  'tickets.list',
  'tickets.get',
  'tickets.attachFile',
  'tickets.detachFile',
  'tickets.listAttachments',

  'backup.create',
  'backup.restore',
  'backup.list',
  'backup.delete',

  'audit.list',
  'audit.stats',
  'audit.export',

  'copilot.export',

  'updater.check',
  'updater.install',

  'vault.upload',
  'vault.download',
  'vault.reveal',
  'vault.list',
  'vault.search',
  'vault.delete',
  'vault.verify',
  'vault.stats',
] as const;

/** The channels that `boot/*` and `index.ts` answer themselves, on the same `ipcMain`. */
const BOOT_CHANNELS = [
  'rag.stats',
  'rag.rebuildAll',
  'rag.deleteForCompany',

  'paperclip.preview',
  'paperclip.savePackage',

  'privateOperator.plan',
  'privateOperator.snapshot',

  'enhancedAi.stats',
  'enhancedAi.query',
  'enhancedAi.indexWithSemanticChunking',
  'enhancedAi.extractAndStoreFacts',
  'enhancedAi.queryKnowledge',
  'enhancedAi.createPlan',
  'enhancedAi.getStats',

  'command.parse',
  'command.execute',
  'command.history',
  'command.suggest',
  'command.stop',
  'command.getRunSnapshot',

  'copilot.insights',
  'copilot.dismiss',
  'copilot.ask',
  'copilot.configure',
] as const;

/** Every channel anyone answers. `unregisterIpc()` is the only teardown there is. */
export const REQUEST_CHANNELS: readonly string[] = [
  ...HANDLER_CHANNELS,
  ...BOOT_CHANNELS,
  ...SYSTEM_DIALOG_CHANNELS,
  ...LOCAL_GGUF_LIBRARY_CHANNELS,
  ...LOCAL_GGUF_RUNTIME_CHANNELS,
  ...LOCAL_GGUF_HF_CHANNELS,
  ...LOCAL_GGUF_BENCHMARK_CHANNELS,
  ...LOCAL_GGUF_ENDPOINT_CHANNELS,
];

/** Channel name for the one-way bus to renderer fan-out. */
const EVENT_CHANNEL = 'events.dashboard';

type HandlerChannel = (typeof HANDLER_CHANNELS)[number];
type HandlerName<Channel extends string> = Channel extends `${infer Area}.${infer Action}`
  ? `${Area}${Capitalize<Action>}`
  : never;

function handlerName(channel: HandlerChannel): HandlerName<HandlerChannel> {
  const [area = '', action = ''] = channel.split('.');
  return `${area}${action.charAt(0).toUpperCase()}${action.slice(1)}` as HandlerName<HandlerChannel>;
}

/** Sends a bus event to every open window. */
function forwardToWindows(event: DashboardEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    try {
      win.webContents.send(EVENT_CHANNEL, event);
    } catch (err) {
      // One failing window must not stop the others, or throw into the bus.
      console.error(
        `[ipc/register] failed to forward event ${event.id} (${event.type}) to window ${win.id}:`,
        err,
      );
    }
  }
}

/** Mounts `handlers`, starts forwarding `bus`, and returns the teardown for `app.will-quit`. */
export function registerIpcHandlers(handlers: IpcHandlers, bus: EventBus): () => void {
  for (const channel of HANDLER_CHANNELS) {
    const name = handlerName(channel);
    ipcMain.handle(channel, async (_event, request) => {
      // Each handler validates its own request; the renderer's types prove nothing here.
      const answer = handlers[name] as (request: unknown) => unknown;
      return answer.call(handlers, request);
    });
  }

  const unsubscribe = bus.subscribe(forwardToWindows);

  return function unregister(): void {
    for (const channel of REQUEST_CHANNELS) ipcMain.removeHandler(channel);
    unsubscribe();
  };
}
