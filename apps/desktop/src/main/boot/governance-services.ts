/**
 * Boot phase 5e — runtime profiles + sessions, the proactive heartbeat,
 * tickets, budget governance, the approval inbox (with delegated-ticket
 * pickup), routines, and company portability.
 *
 * Three things this phase wires are only built later in the boot sequence,
 * so they are reached lazily, at call time, never captured here as values:
 *
 *   - the orchestrator → `runtime.orchestrator`;
 *   - the routine ticket creator (needs the IPC handlers) →
 *     `deps.getRoutineTicketCreator()`;
 *   - the role loader → `deps.getRoleLoader()`.
 */

import { join } from 'node:path';

import { app } from 'electron';

import type { TeamXDb } from '../db/client.js';
import { userDataDir } from '../db/paths.js';
import { createAgentWakeupRequestsRepo } from '../db/repos/agent-wakeup-requests.js';
import { createPendingDelegationsRepo } from '../db/repos/pending-delegations.js';
import type { RuntimeProfilesRepo } from '../db/repos/runtime-profiles.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { HUMAN_USER_ID } from '../ipc/handlers.js';
import { createAgentWakeupQueue } from '../orchestrator/agent-wakeup-queue.js';
import { createHeartbeatService } from '../orchestrator/heartbeat-service.js';
import { startTurn } from '../orchestrator/start-turn.js';
import { describeDelegation } from '../orchestrator/turn-instruction.js';
import { createApprovalInboxService } from '../services/approval-inbox-service.js';
import { createBudgetGovernanceService } from '../services/budget-governance-service.js';
import { createCompanyPortabilityService } from '../services/company-portability-service.js';
import { createExternalRuntimeAdapters } from '../services/external-runtime-adapters.js';
import { getProvidersService } from '../services/providers.js';
import type { RoleLoader } from '../services/role-loader.js';
import {
  type RoutineServiceCreateTicketInput,
  createRoutineService,
} from '../services/routine-service.js';
import { createRuntimeAuditNormalizer } from '../services/runtime-audit-normalizer-service.js';
import { createRuntimeOperationsService } from '../services/runtime-operations-service.js';
import { createRuntimeProfilesService } from '../services/runtime-profiles-service.js';
import { createRuntimeSessionService } from '../services/runtime-session-service.js';
import { findStaff, isStaff } from '../services/staff.js';
import { ensureSystemAgent, ensureSystemCopilot } from '../services/system-agent-bootstrap.js';

import type { PlatformServices } from './platform-services.js';
import type { Repositories } from './repositories.js';
import { runtime } from './runtime-state.js';
import { startScheduledWork } from './scheduled-work.js';

export type RoutineTicketCreator = (
  input: RoutineServiceCreateTicketInput,
) => Promise<{ ticketId: string }>;

export interface GovernanceServicesDeps
  extends Pick<
      Repositories,
      | 'companiesRepo'
      | 'employeesRepo'
      | 'runtimeProfilesRepo'
      | 'runtimeSessionsRepo'
      | 'ticketCheckoutsRepo'
      | 'toolCallsRepo'
      | 'budgetsRepo'
      | 'runsRepo'
      | 'routinesRepo'
      | 'scheduleItemsRepo'
      | 'threadsRepo'
      | 'messagesRepo'
      | 'turnRequestsRepo'
      | 'runInTransaction'
      | 'authorityRepo'
      | 'projectsRepo'
      | 'goalsRepo'
      | 'orgEdgesRepo'
      | 'extensionsRegistry'
      | 'extensionsRepo'
      | 'skillAssignmentsRepo'
    >,
    Pick<
      PlatformServices,
      | 'bus'
      | 'artifactService'
      | 'operatorAccessService'
      | 'skillsService'
      | 'secretsStore'
      | 'interruptedRunIds'
    > {
  db: TeamXDb;
  /** Live read: the creator is assigned once the IPC handlers exist. */
  getRoutineTicketCreator: () => RoutineTicketCreator | null;
  /** Live read: the role loader is built after this phase. */
  getRoleLoader: () => RoleLoader;
}

export type GovernanceServices = ReturnType<typeof bootGovernanceServices>;

export function bootGovernanceServices(deps: GovernanceServicesDeps) {
  const {
    db,
    companiesRepo,
    employeesRepo,
    runtimeProfilesRepo,
    runtimeSessionsRepo,
    ticketCheckoutsRepo,
    toolCallsRepo,
    budgetsRepo,
    runsRepo,
    routinesRepo,
    threadsRepo,
    messagesRepo,
    authorityRepo,
    projectsRepo,
    goalsRepo,
    orgEdgesRepo,
    extensionsRegistry,
    extensionsRepo,
    skillAssignmentsRepo,
    bus,
    artifactService,
    operatorAccessService,
    skillsService,
    secretsStore,
    interruptedRunIds,
    runInTransaction,
    getRoutineTicketCreator,
    getRoleLoader,
  } = deps;

  const providersService = getProvidersService();
  const runtimeProfilesService = createRuntimeProfilesService({
    runtimeProfilesRepo,
    employeesRepo,
    providersService,
  });
  ensureDefaultRuntimeProfileBindings({
    companiesRepo,
    employeesRepo,
    runtimeProfilesRepo,
  });
  const runtimeAuditNormalizer = createRuntimeAuditNormalizer({
    bus,
    toolCallsRepo,
    artifactService,
  });
  const runtimeSessionService = createRuntimeSessionService({
    runtimeSessionsRepo,
    runtimeAuditNormalizer,
  });
  const runtimeOperationsService = createRuntimeOperationsService({
    runtimeSessionService,
    ticketCheckoutsRepo,
  });

  // Records who is woken by a routine, a ticket or the schedule. The heartbeat
  // starts once the orchestrator runs.
  const agentWakeupRequestsRepo = createAgentWakeupRequestsRepo(db);
  runtime.heartbeatServiceInstance = createHeartbeatService({
    agentWakeupRequestsRepo,
    employeesRepo,
    bus,
    startScheduledWork: (request, onStored) => {
      if (!runtime.orchestrator) throw new Error('The orchestrator is not running');
      const { orchestrator } = runtime;
      startScheduledWork({ ...deps, ticketsRepo, orchestrator }, request, onStored);
    },
  });
  const agentWakeupQueueInstance = createAgentWakeupQueue({
    heartbeatService: runtime.heartbeatServiceInstance,
  });
  const ticketsRepo = createTicketsRepo(db, agentWakeupQueueInstance);
  // C4 (audit 2026-05-07) — write-side amber gate holding table.
  const pendingDelegationsRepo = createPendingDelegationsRepo(db);

  runtime.budgetGovernanceServiceInstance = createBudgetGovernanceService({
    budgetsRepo,
    employeesRepo,
    runsRepo,
    ticketsRepo,
    routinesRepo,
    runtimeProfilesService,
    runInTransaction,
    bus,
    operatorId: operatorAccessService.getLocalOwnerId(),
    orchestrator: {
      pauseCompany: async (companyId) => {
        if (!runtime.orchestrator) throw new Error('[budgets] the orchestrator is not running');
        // Not awaited: that waits for running turns, and one of them may be asking.
        void runtime.orchestrator.pauseCompany(companyId, 'budget');
      },
      resumeCompany: (companyId) => runtime.orchestrator?.resumeCompany(companyId, 'budget'),
      isPausedForBudget: (companyId) =>
        runtime.orchestrator?.isCompanyPaused(companyId, 'budget') ?? false,
      retryHeldTurns: () => runtime.orchestrator?.retryHeldTurns(),
    },
  });
  for (const runId of interruptedRunIds) {
    void runtime.budgetGovernanceServiceInstance.recordRunSpend(runId).catch((err: unknown) => {
      console.error(`[budgets] could not record the spend of interrupted run ${runId}:`, err);
    });
  }
  const externalRuntimeAdapters = createExternalRuntimeAdapters({
    secretsStore,
    userDataDir: userDataDir(),
    runtimeSessionService,
    ticketCheckoutsRepo,
    runtimeAuditNormalizer,
    budgetAdmissionGate: runtime.budgetGovernanceServiceInstance,
  });
  /**
   * Starts the work on a delegated ticket you approved: gives it a thread,
   * posts the hand-over there and queues the assignee's first reply. The
   * orchestrator is built in a later boot phase, so it is read when needed.
   */
  const materializeDelegatedTicket = async (args: {
    ticketId: string;
    employeeId: string;
    companyId: string;
    actorId: string;
    actorKind: string;
  }): Promise<{ threadId: string; triggerMessageId: string }> => {
    if (!runtime.orchestrator) {
      throw new Error('[delegation] orchestrator is unavailable for delegated ticket pickup');
    }
    const ticket = ticketsRepo.getById(args.ticketId);
    if (!ticket || ticket.companyId !== args.companyId) {
      throw new Error(
        `[delegation] delegated ticket "${args.ticketId}" is not available in company "${args.companyId}"`,
      );
    }
    const assignee = findStaff(employeesRepo, args.employeeId);
    if (!assignee || assignee.companyId !== args.companyId) {
      throw new Error(
        `[delegation] delegated assignee "${args.employeeId}" is not available in company "${args.companyId}"`,
      );
    }

    const request = runInTransaction(() => {
      let threadId = ticket.threadId;
      if (!threadId) {
        threadId = threadsRepo.create({
          companyId: args.companyId,
          kind: 'ticket',
          subject: ticket.title,
          createdBy: args.actorId,
        });
        ticketsRepo.setThreadId(args.ticketId, threadId);
      }

      const ensureMember = (memberId: string, memberKind: 'user' | 'employee'): void => {
        const isMember = threadsRepo
          .listMembers(threadId)
          .some((member) => member.memberId === memberId && member.memberKind === memberKind);
        if (!isMember) threadsRepo.addMember({ threadId, memberId, memberKind });
      };
      ensureMember(HUMAN_USER_ID, 'user');
      ensureMember(args.employeeId, 'employee');
      if (args.actorKind === 'employee' && args.actorId !== args.employeeId) {
        ensureMember(args.actorId, 'employee');
      }

      const messageId = messagesRepo.append({
        threadId,
        authorId: args.actorId,
        authorKind: args.actorKind === 'user' ? 'user' : 'employee',
        isAgentInitiated: args.actorKind !== 'user',
        content: describeDelegation(
          employeesRepo.getById(args.actorId)?.name ?? args.actorId,
          ticket,
        ),
      });
      ticketsRepo.recordOpening({ ticketId: ticket.id, messageId, kind: 'delegation' });
      const asked = {
        kind: 'agent-reply' as const,
        threadId,
        employeeId: args.employeeId,
        messageId,
        source: { kind: 'delegation' as const, ticketId: ticket.id },
      };
      deps.turnRequestsRepo.add(asked);
      return asked;
    });
    const { orchestrator } = runtime;
    startTurn({ orchestrator, messagesRepo, bus }, { companyId: args.companyId, ...request });
    return { threadId: request.threadId, triggerMessageId: request.messageId };
  };

  runtime.approvalInboxServiceInstance = createApprovalInboxService({
    budgetsRepo,
    authorityRepo,
    artifactService,
    // C4 (audit 2026-05-07) — surface and materialize delegation
    // requests in the operator inbox.
    pendingDelegationsRepo,
    ticketsRepo,
    projectsRepo,
    employeesRepo,
    routinesRepo,
    bus,
    orchestrator: {
      queueDelegatedTicket: materializeDelegatedTicket,
    },
  });

  runtime.routineServiceInstance = createRoutineService({
    routinesRepo,
    companiesRepo,
    employeesRepo,
    bus,
    budgetGovernance: runtime.budgetGovernanceServiceInstance,
    artifactService,
    agentWakeupQueue: agentWakeupQueueInstance, // ✅ PROACTIVE EXECUTION BRIDGE
    createTicket: async (input) => {
      const routineTicketCreator = getRoutineTicketCreator();
      if (!routineTicketCreator) {
        throw new Error('[main] routine ticket creator is not wired yet');
      }
      return routineTicketCreator(input);
    },
  });

  const companyPortabilityService = createCompanyPortabilityService({
    companiesRepo,
    employeesRepo,
    orgEdgesRepo,
    goalsRepo,
    projectsRepo,
    ticketsRepo,
    runtimeProfilesService,
    runtimeProfilesRepo,
    routineService: runtime.routineServiceInstance,
    routinesRepo,
    budgetGovernanceService: runtime.budgetGovernanceServiceInstance,
    budgetsRepo,
    extensionsRegistry,
    extensionsRepo,
    skillsService,
    skillAssignmentsRepo,
    authorityRepo,
    operatorAccessService,
    ensureSystemForCompany: (companyId) => {
      const roleLoader = getRoleLoader();
      const agent = ensureSystemAgent({ db, companyId, roleLookup: roleLoader });
      const copilot = ensureSystemCopilot({ db, companyId, roleLookup: roleLoader });
      return {
        agentEmployeeId: agent.employeeId,
        copilotEmployeeId: copilot.employeeId,
        agentCreated: agent.created,
        copilotCreated: copilot.created,
      };
    },
    providerExists: (providerId) => providersService.get(providerId) !== null,
    exportRootDir: join(userDataDir(), 'portability'),
    appVersion: app.getVersion(),
    roleLookup: { getSpec: (roleId) => getRoleLoader().getSpec(roleId) },
    runInTransaction,
  });

  return {
    // Also published on `runtime`; these values are for construction-time
    // wiring in later phases. Closures that must see shutdown read `runtime`.
    budgetGovernanceService: runtime.budgetGovernanceServiceInstance,
    approvalInboxService: runtime.approvalInboxServiceInstance,
    routineService: runtime.routineServiceInstance,
    providersService,
    runtimeProfilesService,
    runtimeOperationsService,
    agentWakeupRequestsRepo,
    ticketsRepo,
    pendingDelegationsRepo,
    externalRuntimeAdapters,
    companyPortabilityService,
  };
}

function ensureDefaultRuntimeProfileBindings(args: {
  companiesRepo: Repositories['companiesRepo'];
  employeesRepo: Repositories['employeesRepo'];
  runtimeProfilesRepo: RuntimeProfilesRepo;
}): void {
  for (const company of args.companiesRepo.list()) {
    if (company.status === 'archived') continue;
    const profile = args.runtimeProfilesRepo
      .listByCompany(company.id)
      .find((row) => row.enabled && row.kind === 'teamx-internal');
    if (!profile) continue;

    for (const employee of args.employeesRepo.listVisibleByCompany(company.id)) {
      if (!isStaff(employee)) continue;
      if (args.runtimeProfilesRepo.getBinding(company.id, employee.id)) continue;
      args.runtimeProfilesRepo.upsertBinding({
        companyId: company.id,
        employeeId: employee.id,
        runtimeProfileId: profile.id,
      });
    }
  }
}
