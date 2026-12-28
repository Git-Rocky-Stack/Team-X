/** Runs one turn: gathers what the employee reads and may use, then lets the model work. */

import type { CompanyRow } from '../db/repos/companies.js';
import type { EmployeeRow } from '../db/repos/employees.js';
import type { MessageRow } from '../db/repos/messages.js';
import type { ThreadRow } from '../db/repos/threads.js';
import type { TurnSource } from '../db/repos/turn-requests.js';
import { findStaff } from '../services/staff.js';

import {
  type EnqueueAgentReplyFn,
  type MaterializeColleagueAssignmentFn,
  buildBuiltInTools,
} from './built-in-tools.js';
import type { BuildOrchestratorOptions, ResolvedProvider } from './contracts.js';
import { type TurnCommands, createTurnCommands } from './execution/turn-commands.js';
import { runAgent } from './run-agent.js';
import type { ThreadMemory } from './thread-memory.js';
import {
  classifyCheckpointFailure,
  mapAgentHistory,
  mapHistory,
  messageAbove,
  summarizeCheckpointCompletion,
} from './turn-context.js';

/** Steps a turn may take when only the built-in tools are on offer. */
const BUILT_IN_TOOL_STEPS = 5;

export interface TurnTask {
  kind: 'chat' | 'agent-reply';
  threadId: string;
  employeeId: string;
  /** The message this turn answers. */
  messageId: string;
  /** Set for a turn in a meeting, which reads this instead of the conversation. */
  meetingPrompt?: string;
  /** What the turn is for, when that can be called off while it waits. */
  source?: TurnSource;
}

/** `held`: it has to wait again, and what was prepared is out of date by then. */
export type TurnOutcome = 'ran' | 'held' | 'not-needed';

export interface TurnRunnerDeps
  extends Pick<
    BuildOrchestratorOptions,
    | 'bus'
    | 'messagesRepo'
    | 'runsRepo'
    | 'budgetGovernance'
    | 'employeesRepo'
    | 'companiesRepo'
    | 'threadsRepo'
    | 'ticketsRepo'
    | 'calcCost'
    | 'runInTransaction'
    | 'resolveSystemPrompt'
    | 'resolveTools'
    | 'resolveExecutionWorkspace'
    | 'resolveToolAccess'
    | 'vaultService'
    | 'now'
    | 'runTimeoutMs'
    | 'runIdleTimeoutMs'
    | 'userDataDir'
  > {
  memory: ThreadMemory;
  /** Brings what the turn is asked up to date with the record it is about. */
  updateInstruction: (task: TurnTask) => boolean;
  /** What was said in the turn's conversation, without what waits for a turn of its own. */
  readConversation: (task: TurnTask) => MessageRow[];
  /** Whether the budgets allow it. Asked once a turn is prepared, because that takes a while. */
  isWithinBudget: (
    task: TurnTask,
    companyId: string,
    provider: ResolvedProvider,
  ) => Promise<boolean>;
  payingTicketOf: (task: TurnTask) => string | null;
  /**
   * The last look, right before the run opens. Null when it may; throws what the
   * person should be told instead of an answer.
   */
  whyNotNow: (task: TurnTask) => 'held' | 'not-needed' | null;
  /** Keeps the request from later turns. False when it stands although its turn was stopped. */
  withdrawRequest: (task: TurnTask) => boolean;
  enqueueAgentReply: EnqueueAgentReplyFn;
  materializeColleagueAssignment: MaterializeColleagueAssignmentFn;
}

export type RunTurn = (
  task: TurnTask,
  provider: ResolvedProvider,
  signal: AbortSignal,
  run: {
    /** Called while the run is stored. When it throws, there is no run. */
    onCreated: () => void;
    /** Called once the run is stored. From then on it reports its own failure. */
    onOpened: () => void;
    /** Called once the run has ended, before the event that says so. */
    onClosed: () => void;
  },
) => Promise<TurnOutcome>;

export function createTurnRunner(deps: TurnRunnerDeps): RunTurn {
  const {
    bus,
    messagesRepo,
    runsRepo,
    budgetGovernance,
    employeesRepo,
    companiesRepo,
    threadsRepo,
    ticketsRepo,
    calcCost,
    runInTransaction,
    resolveSystemPrompt,
    resolveTools,
    resolveExecutionWorkspace,
    resolveToolAccess,
    vaultService,
    now = Date.now,
    runTimeoutMs,
    runIdleTimeoutMs,
    userDataDir,
    memory,
    updateInstruction,
    readConversation,
    isWithinBudget,
    payingTicketOf,
    whyNotNow,
    withdrawRequest,
    enqueueAgentReply,
    materializeColleagueAssignment,
  } = deps;

  function resolveCurrentTicketId(args: {
    thread: ThreadRow;
    companyId: string;
    employeeId: string;
  }): string | null {
    if (args.thread.kind !== 'ticket' || !ticketsRepo) return null;
    const ticket = ticketsRepo.getByThreadId(args.thread.id);
    if (!ticket || ticket.companyId !== args.companyId) return null;
    if (ticket.assigneeId === args.employeeId) return ticket.id;
    const isTicketParticipant = threadsRepo
      .listMembers(args.thread.id)
      .some((member) => member.memberKind === 'employee' && member.memberId === args.employeeId);
    if (!isTicketParticipant) return null;
    return ticket.id;
  }

  function buildExecutionDeps(employee: EmployeeRow, company: CompanyRow) {
    if (!userDataDir) return undefined;
    const workspaceRoot = resolveExecutionWorkspace?.({ employee, company }) ?? null;
    return {
      userDataDir,
      companySlug: company.slug,
      companyId: company.id,
      employeeId: employee.id,
      ...(vaultService ? { vault: vaultService } : {}),
      ...(workspaceRoot ? { workspaceRoot } : {}),
    };
  }

  function builtInToolsFor(employee: EmployeeRow, company: CompanyRow, commands: TurnCommands) {
    const execution = buildExecutionDeps(employee, company);
    return buildBuiltInTools(
      {
        bus,
        employees: employeesRepo,
        messages: messagesRepo,
        threads: threadsRepo,
        enqueueAgentReply,
        materializeColleagueAssignment,
        execution: execution && { ...execution, commands },
        access: resolveToolAccess?.({ employee, company }),
      },
      employee.id,
      company.id,
    );
  }

  return async function runTurn(task, provider, signal, run) {
    const thread = threadsRepo.getById(task.threadId);
    if (!thread) {
      throw new Error(`orchestrator: thread not found: ${task.threadId}`);
    }

    const employee = findStaff(employeesRepo, task.employeeId);
    if (!employee) {
      throw new Error(`orchestrator: employee not found: ${task.employeeId}`);
    }
    if (employee.companyId !== thread.companyId) {
      throw new Error(
        `orchestrator: employee ${task.employeeId} does not belong to ` +
          `thread ${task.threadId}'s company`,
      );
    }

    const company = companiesRepo.getById(thread.companyId);
    if (!company) {
      throw new Error(`orchestrator: company not found: ${thread.companyId}`);
    }

    let currentRunId = '';
    const getRunId = () => currentRunId;

    const { meetingPrompt } = task;
    const inMeeting = meetingPrompt !== undefined;
    const [baseSystem, toolConfig] = await Promise.all([
      resolveSystemPrompt({ employee, company, threadId: task.threadId }),
      resolveTools && !inMeeting ? resolveTools({ employee, company, getRunId }) : null,
    ]);

    updateInstruction(task);
    const conversation = readConversation(task);
    const rawHistory = inMeeting
      ? [{ role: 'user' as const, content: meetingPrompt }]
      : task.kind === 'chat'
        ? mapHistory(conversation, task.messageId)
        : mapAgentHistory(conversation, task.employeeId, task.messageId);
    const executionContext = await memory.prepareExecutionContext({
      companyId: company.id,
      threadId: task.threadId,
      employeeId: task.employeeId,
      system: baseSystem,
      rawHistory,
      mode: task.kind,
      conversation,
      taskMessageId: task.messageId,
      readsTask: !inMeeting,
    });
    const currentTicketId = resolveCurrentTicketId({
      thread,
      companyId: company.id,
      employeeId: task.employeeId,
    });
    const commands = createTurnCommands();
    const builtInSpecs = inMeeting ? [] : builtInToolsFor(employee, company, commands);

    let finalTools: Record<string, unknown> | undefined;
    let finalMaxSteps = 1;

    const { buildProviderTools } = await import('@team-x/provider-router');
    const builtInToolsRecord = buildProviderTools(builtInSpecs);
    if (toolConfig) {
      finalTools = { ...builtInToolsRecord, ...toolConfig.tools };
      finalMaxSteps = toolConfig.maxSteps;
    } else if (builtInSpecs.length > 0) {
      finalTools = builtInToolsRecord;
      finalMaxSteps = BUILT_IN_TOOL_STEPS;
    }

    // Given up meanwhile, it must not ask for more budget either.
    signal.throwIfAborted();
    const isAffordable = await isWithinBudget(task, company.id, provider);
    // Nothing may wait from here until the run is open: what was looked at could change.
    signal.throwIfAborted();
    const obstacle = whyNotNow(task);
    if (obstacle) return obstacle;
    if (!isAffordable) return 'held';

    let isWithdrawn = false;
    try {
      const result = await runAgent(
        {
          bus,
          messages: messagesRepo,
          runs: runsRepo,
          budgetGovernance,
          calcCost,
          runInTransaction,
          now,
        },
        {
          companyId: company.id,
          threadId: task.threadId,
          employeeId: task.employeeId,
          parentId: messageAbove(thread, task),
          system: executionContext.system,
          messages: inMeeting ? rawHistory : executionContext.messages,
          provider: provider.stream,
          providerName: provider.providerName,
          model: provider.model,
          runtimeProfileId: provider.runtimeProfileId ?? null,
          payingTicketId: payingTicketOf(task),
          currentTicketId,
          signal,
          timeoutMs: runTimeoutMs,
          idleTimeoutMs: runIdleTimeoutMs,
          endPrograms: commands.end,
          onRunCreated: run.onCreated,
          onRunOpened: (runId) => {
            currentRunId = runId;
            run.onOpened();
          },
          onRunClosed: run.onClosed,
          onStoppedUnanswered: () => {
            isWithdrawn = withdrawRequest(task);
          },
          ...(finalTools ? { tools: finalTools, maxSteps: finalMaxSteps } : {}),
        },
      );
      threadsRepo.updateLastMessageAt(task.threadId, now());
      const finalRows = readConversation(task);
      memory.recordRunCheckpoint({
        companyId: company.id,
        threadId: task.threadId,
        employeeId: task.employeeId,
        messageId: task.messageId,
        rows: finalRows,
        packedContext: executionContext.packedContext,
        runId: result.runId,
        checkpointKind: 'completion',
        progressSummary: summarizeCheckpointCompletion(
          result.promptTokens,
          result.completionTokens,
          result.latencyMs,
          executionContext.packedContext?.resumeOrigin,
        ),
      });
      memory.refreshThreadDigest({
        companyId: company.id,
        threadId: task.threadId,
        employeeId: task.employeeId,
        threadSubject: thread.subject,
        rows: finalRows,
        packedContext: executionContext.packedContext,
      });
      return 'ran';
    } catch (err) {
      threadsRepo.updateLastMessageAt(task.threadId, now());
      const failure = classifyCheckpointFailure(
        err,
        signal.aborted,
        executionContext.packedContext?.resumeOrigin,
      );
      // Nothing goes on from a request that no longer stands.
      if (failure && !isWithdrawn) {
        memory.recordRunCheckpoint({
          companyId: company.id,
          threadId: task.threadId,
          employeeId: task.employeeId,
          messageId: task.messageId,
          rows: readConversation(task),
          packedContext: executionContext.packedContext,
          runId: currentRunId || null,
          checkpointKind: failure.checkpointKind,
          progressSummary: failure.progressSummary,
          blockers: failure.blockers,
          nextAction: failure.nextAction,
        });
      }
      throw err;
    }
  };
}
