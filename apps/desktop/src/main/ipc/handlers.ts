/**
 * Composes the handler modules under `./handlers/` into the one record that
 * `./register.ts` mounts on `ipcMain`. Nothing here or below imports
 * Electron, so every channel can be tested with in-memory repositories and a
 * stub orchestrator.
 */

import { createAutonomyHandlers } from './handlers/autonomy.js';
import { createChatHandlers } from './handlers/chat.js';
import { createCompaniesHandlers } from './handlers/companies.js';
import { createHandlerContext } from './handlers/context.js';
import type { IpcHandlers } from './handlers/contract.js';
import type { IpcHandlerDeps } from './handlers/deps.js';
import { createEmployeesHandlers } from './handlers/employees.js';
import { createExtensionsHandlers } from './handlers/extensions.js';
import { createOperatorsCloudHandlers } from './handlers/operators-cloud.js';
import { createPlanningHandlers } from './handlers/planning.js';
import { createProactiveUpdaterHandlers } from './handlers/proactive-updater.js';
import { createProvidersDataHandlers } from './handlers/providers-data.js';
import { createScheduleHandlers } from './handlers/schedule.js';
import { createSettingsHandlers } from './handlers/settings.js';
import { createTicketAttachmentsHandlers } from './handlers/ticket-attachments.js';
import { createTicketsHandlers } from './handlers/tickets.js';

export * from './handlers/deps.js';
export type { IpcHandlers } from './handlers/contract.js';
export type { IpcHandlerDeps } from './handlers/deps.js';

/**
 * Compose the per-context handler modules into the one record
 * `register.ts` wires to `ipcMain.handle`. Each module owns one bounded
 * context (audit 2026-10-07 P1-7); the `IpcHandlers` annotation makes the
 * compiler prove the composition covers every channel.
 */
export function createIpcHandlers(deps: IpcHandlerDeps): IpcHandlers {
  // Delegating handlers resolve their sibling through the composed record,
  // never through a receiver, so destructuring one handler off it is safe.
  // The getter runs only inside handler bodies, after `impl` is initialised.
  const ctx = createHandlerContext(deps, () => impl);
  const impl: IpcHandlers = {
    ...createCompaniesHandlers(ctx),
    ...createOperatorsCloudHandlers(ctx),
    ...createAutonomyHandlers(ctx),
    ...createScheduleHandlers(ctx),
    ...createEmployeesHandlers(ctx),
    ...createChatHandlers(ctx),
    ...createExtensionsHandlers(ctx),
    ...createPlanningHandlers(ctx),
    ...createSettingsHandlers(ctx),
    ...createProvidersDataHandlers(ctx),
    ...createTicketsHandlers(ctx),
    ...createTicketAttachmentsHandlers(ctx),
    ...createProactiveUpdaterHandlers(ctx),
  };
  return impl;
}
