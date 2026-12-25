import { app } from 'electron';

import { closeDb } from '../db/client.js';

import { relaunchAfterExit } from './relaunch.js';
import { type RuntimeState, runtime } from './runtime-state.js';

/**
 * What a quit stops, in this order:
 *
 *   1. Everything that starts work on its own: model calls outside a turn, timers
 *      and event listeners.
 *   2. The work itself. Command-palette runs and the orchestrator's turns get
 *      their last rows written, so nothing is left "running" in the database.
 *   3. What that work ran on: model servers, downloads, watchers, IPC, tools.
 *
 * The database closes after all of them, because each may write a last row.
 */
const STEPS = [
  step('modelCallGateInstance', (modelCalls) => modelCalls.close()),
  step('heartbeatServiceInstance', (heartbeat) => heartbeat.stop()),
  step('companyPausesInstance', (pauses) => pauses.stop()),
  step('routineServiceInstance', (routines) => routines.stopAll()),
  step('commandServiceInstance', (commands) => commands.stop()),
  step('ragIndexerInstance', (indexer) => indexer.stop()),
  step('copilotEventWindowInstance', (events) => events.stop()),
  step('copilotEventTriggerInstance', (trigger) => trigger.stop()),
  step('copilotAnalyzerServiceInstance', (analyzer) => analyzer.stopAll()),
  step('localGgufRuntimeInstance', (gpuProbe) => gpuProbe.dispose()),
  step('agenticLoopServiceInstance', (runs) => runs.stopAll()),
  step('orchestrator', (orchestrator) => orchestrator.shutdown()),
  step('poolServiceInstance', (localModels) => localModels.shutdownAll()),
  step('hfServiceInstance', (downloads) => downloads.dispose()),
  step('libraryServiceInstance', (library) => library.dispose()),
  step('unregisterIpc', (unregister) => unregister()),
  step('mcpHostInstance', (mcpHost) => mcpHost.shutdown()),
];

/**
 * Stops one service if it was started, then clears its handle. A step that
 * fails must not keep the others from running, or the app from closing.
 */
function step<K extends keyof RuntimeState>(
  key: K,
  stop: (service: NonNullable<RuntimeState[K]>) => unknown,
): () => Promise<void> {
  return async () => {
    const service = runtime[key];
    if (service === null) return;
    try {
      await stop(service as NonNullable<RuntimeState[K]>);
    } catch (err) {
      console.error(`[main] could not stop ${key}:`, err);
    }
    runtime[key] = null as RuntimeState[K];
  };
}

let shuttingDown = false;

async function stopServices(): Promise<void> {
  for (const stop of STEPS) await stop();
}

export function registerGracefulShutdown(): void {
  app.on('will-quit', (event) => {
    // Quitting waits until `app.exit` below. `app.quit()` instead would come
    // back here, which under Playwright never ended.
    event.preventDefault();
    if (shuttingDown) return;
    shuttingDown = true;
    void stopServices()
      .then(closeDb)
      .catch((err: unknown) => console.error('[main] could not close the database:', err))
      .finally(() => {
        console.log('[main] shutdown complete, exiting');
        app.exit(0);
      });
  });
}

/**
 * Only one app may use a profile: two would work through the same queue and
 * close each other's runs. A second start shows the window of the first instead.
 */
export function claimSingleInstance(showWindow: () => void): void {
  if (!app.requestSingleInstanceLock()) {
    console.log('[main] Team-X is already open with this profile; showing that window');
    // Ends this process at once, before it can open the database.
    app.exit(0);
  }
  app.on('second-instance', () => {
    if (shuttingDown) relaunchAfterExit();
    else showWindow();
  });
}
