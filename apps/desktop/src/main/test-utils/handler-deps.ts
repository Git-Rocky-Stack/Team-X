import type { IpcHandlerDeps } from '../ipc/handlers.js';

import { makeHardwareProfile } from './hardware-profile.js';

function failOnUse(name: string): () => never {
  return () => {
    throw new Error(`the handler used "${name}", which this test does not provide`);
  };
}

/** Stands in for a dependency the test left out: the first use names it. */
function notProvided(name: string): never {
  return new Proxy({}, { get: failOnUse(name) }) as never;
}

/**
 * Every dependency of the IPC handlers, so a test names only the ones it is about. Optional
 * dependencies stay unwired, as handlers treat a missing one in their own way.
 */
export function makeHandlerDeps(provided: Partial<IpcHandlerDeps>): IpcHandlerDeps {
  return {
    companiesRepo: notProvided('companiesRepo'),
    employeesRepo: notProvided('employeesRepo'),
    threadsRepo: notProvided('threadsRepo'),
    messagesRepo: notProvided('messagesRepo'),
    ticketsRepo: notProvided('ticketsRepo'),
    ticketAttachmentsRepo: notProvided('ticketAttachmentsRepo'),
    goalsRepo: notProvided('goalsRepo'),
    projectsRepo: notProvided('projectsRepo'),
    scheduleItemsRepo: notProvided('scheduleItemsRepo'),
    turnRequestsRepo: { add: () => undefined, list: () => [] },
    runInTransaction: (work) => work(),
    meetingsRepo: notProvided('meetingsRepo'),
    orgEdgesRepo: notProvided('orgEdgesRepo'),
    runsRepo: notProvided('runsRepo'),
    eventsRepo: notProvided('eventsRepo'),
    orchestrator: notProvided('orchestrator'),
    meetingService: notProvided('meetingService'),
    roleLookup: notProvided('roleLookup'),
    mcpHost: notProvided('mcpHost'),
    mcpServersRepo: notProvided('mcpServersRepo'),
    providersService: notProvided('providersService'),
    probeProvider: failOnUse('probeProvider'),
    secretsStore: notProvided('secretsStore'),
    settingsRepo: notProvided('settingsRepo'),
    vaultService: notProvided('vaultService'),
    revealInFolder: failOnUse('revealInFolder'),
    exportDir: failOnUse('exportDir'),
    backupService: notProvided('backupService'),
    auditRepo: notProvided('auditRepo'),
    updaterService: notProvided('updaterService'),
    getHardwareProfile: () => makeHardwareProfile(),
    ...provided,
  };
}
