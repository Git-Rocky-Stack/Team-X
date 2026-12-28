import type {
  ApprovalItem,
  ArtifactRecord,
  AssembledContextBlock,
  AssembledThreadContext,
  RoutineRun,
  RunCheckpoint,
  ThreadDigest,
} from '@team-x/shared-types';

import type { CompanyRow } from '../db/repos/companies.js';
import type { GoalRow } from '../db/repos/goals.js';
import type { MessageRow } from '../db/repos/messages.js';
import type { ProjectRow } from '../db/repos/projects.js';
import type { ThreadRow } from '../db/repos/threads.js';
import type { TicketRow } from '../db/repos/tickets.js';

import {
  type ContextAssemblerEmployeesRepo,
  formatApprovalBlock,
  formatArtifactBlock,
  formatCheckpointBlock,
  formatCompanyBlock,
  formatDigestBlock,
  formatGoalBlock,
  formatProjectBlock,
  formatRosterBlock,
  formatRoutineRunBlock,
  formatTicketBlock,
  shouldIncludeTurn,
  toTurn,
  withTaskLast,
} from './context-blocks.js';
import {
  BLOCK_KIND_ORDER,
  blockPriorityRank,
  checkpointPriority,
  isOpenProject,
  queryTerms,
  rankProjectForContext,
  scoreAgainstTerms,
  shouldIncludeProjectAreaSnapshot,
  sortProjectsForContext,
} from './context-ranking.js';
import {
  type RetrievalConfig,
  type RetrievalEvidencePack,
  type RetrievalRecentMessage,
  type RetrieveEvidenceInput,
  formatEvidenceLine,
} from './retrieval-orchestrator.js';
import type { TicketFiles } from './ticket-files-context.js';

const DEFAULT_CONTEXT_RECENT_TURN_LIMIT = 12;

const DEFAULT_RETRIEVAL_CONFIG: RetrievalConfig = {
  topK: 4,
  threshold: 0.3,
  maxTokens: 600,
  maxQueries: 3,
  maxPerSourceType: 2,
};

function defaultCountTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function pushBlock(
  blocks: AssembledContextBlock[],
  countTokens: (text: string) => number,
  input: Omit<AssembledContextBlock, 'estimatedTokens'>,
): void {
  const body = input.body.trim();
  if (body.length === 0) return;
  blocks.push({
    ...input,
    body,
    estimatedTokens: countTokens(body) + countTokens(input.title),
  });
}

function dedupeRowsById<T extends { id: string }>(rows: T[]): T[] {
  return [...new Map(rows.map((row) => [row.id, row])).values()];
}

export interface AssembleThreadContextInput {
  companyId: string;
  threadId: string;
  employeeId?: string | null;
  recentTurnLimit?: number;
  /** What the turn may read. The whole thread when left out. */
  conversation?: MessageRow[];
  /** The message that the turn answers. */
  taskMessageId?: string;
}

export interface ContextAssemblerServiceDeps {
  companiesRepo: {
    getById(id: string): CompanyRow | null;
  };
  threadsRepo: {
    getById(id: string): ThreadRow | null;
  };
  messagesRepo: {
    listStanding(threadId: string, readerId?: string): MessageRow[];
  };
  employeesRepo?: ContextAssemblerEmployeesRepo;
  ticketsRepo: {
    getById(id: string): TicketRow | null;
    getByThreadId(threadId: string): TicketRow | null;
  };
  readTicketFiles: (ticket: { id: string; companyId: string }) => Promise<TicketFiles | null>;
  projectsRepo: {
    listByCompany(companyId: string): ProjectRow[];
    listTickets(projectId: string): string[];
  };
  goalsRepo: {
    getById(id: string): GoalRow | null;
    listByCompany?(companyId: string): GoalRow[];
  };
  threadDigestService: {
    getLatest(input: { companyId: string; threadId: string }): ThreadDigest | null;
  };
  runCheckpointService: {
    getLatest(input: {
      companyId: string;
      threadId: string;
      reader?: { employeeId: string; messageId: string };
    }): RunCheckpoint | null;
  };
  approvalInboxService?: {
    listItems(input: { companyId: string; status?: ApprovalItem['status'] }): ApprovalItem[];
  };
  routineService?: {
    listRuns(input: { companyId: string; limit?: number }): RoutineRun[];
  };
  routinesRepo?: { getById(id: string): { name: string } | null };
  artifactService?: {
    list(input: { companyId: string; limit?: number }): ArtifactRecord[];
  };
  retrieveEvidence?: (input: RetrieveEvidenceInput) => Promise<RetrievalEvidencePack>;
  getRetrievalConfig?: () => RetrievalConfig;
  countTokens?: (text: string) => number;
  now?: () => number;
}

export function createContextAssemblerService(deps: ContextAssemblerServiceDeps) {
  const {
    companiesRepo,
    threadsRepo,
    messagesRepo,
    employeesRepo,
    ticketsRepo,
    readTicketFiles,
    projectsRepo,
    goalsRepo,
    threadDigestService,
    runCheckpointService,
    approvalInboxService,
    routineService,
    artifactService,
    retrieveEvidence,
    getRetrievalConfig,
    countTokens = defaultCountTokens,
    now = Date.now,
  } = deps;

  /** Evidence is an extra: a search that fails must not cost the turn the rest of its context. */
  async function findEvidence(input: RetrieveEvidenceInput): Promise<RetrievalEvidencePack> {
    const nothing: RetrievalEvidencePack = { queries: [], entries: [] };
    try {
      return (await retrieveEvidence?.(input)) ?? nothing;
    } catch (err) {
      console.warn('[context-assembler] retrieval failed, going on without evidence:', err);
      return nothing;
    }
  }

  return {
    async assembleThreadContext(
      input: AssembleThreadContextInput,
    ): Promise<AssembledThreadContext> {
      const company = companiesRepo.getById(input.companyId);
      if (!company) {
        throw new Error(`[context-assembler] company not found: ${input.companyId}`);
      }
      const thread = threadsRepo.getById(input.threadId);
      if (!thread || thread.companyId !== input.companyId) {
        throw new Error(
          `[context-assembler] thread ${input.threadId} does not belong to company ${input.companyId}`,
        );
      }

      const conversation =
        input.conversation ??
        messagesRepo.listStanding(input.threadId, input.employeeId ?? undefined);
      const recentTurns = withTaskLast(conversation, input.taskMessageId)
        .filter(shouldIncludeTurn)
        .slice(-(input.recentTurnLimit ?? DEFAULT_CONTEXT_RECENT_TURN_LIMIT))
        .map((row) => toTurn(row, countTokens, input.taskMessageId));
      const recentUserText = recentTurns
        .filter((turn) => turn.role === 'user')
        .map((turn) => turn.content)
        .join('\n');
      const includeProjectAreaSnapshot = shouldIncludeProjectAreaSnapshot(recentUserText);
      const recentProjectQueryTerms = queryTerms(recentUserText);

      const blocks: AssembledContextBlock[] = [];
      const digest = threadDigestService.getLatest({
        companyId: input.companyId,
        threadId: input.threadId,
      });
      if (digest) {
        pushBlock(blocks, countTokens, {
          id: `digest:${digest.id}`,
          kind: 'digest',
          priority: 'high',
          title: 'Thread Digest',
          body: formatDigestBlock(digest),
          sourceRefId: digest.id,
          sourceLabel: digest.threadId,
          metadata: {
            freshness: digest.freshness,
            lastSummarizedMessageId: digest.lastSummarizedMessageId,
          },
        });
      }

      const { employeeId, taskMessageId: messageId } = input;
      const checkpoint = runCheckpointService.getLatest({
        companyId: input.companyId,
        threadId: input.threadId,
        ...(employeeId && messageId ? { reader: { employeeId, messageId } } : {}),
      });
      if (checkpoint) {
        pushBlock(blocks, countTokens, {
          id: `checkpoint:${checkpoint.id}`,
          kind: 'checkpoint',
          priority: checkpointPriority(checkpoint),
          title: 'Latest Checkpoint',
          body: formatCheckpointBlock(checkpoint),
          sourceRefId: checkpoint.id,
          sourceLabel: checkpoint.checkpointKind,
          metadata: {
            checkpointKind: checkpoint.checkpointKind,
            runId: checkpoint.runId,
            employeeId: checkpoint.employeeId,
            createdAt: checkpoint.createdAt,
          },
        });
      }

      pushBlock(blocks, countTokens, {
        id: `company:${company.id}`,
        kind: 'company',
        priority: 'medium',
        title: 'Workspace State',
        body: formatCompanyBlock(company),
        sourceRefId: company.id,
        sourceLabel: company.slug,
        metadata: {
          theme: company.theme,
          status: company.status,
        },
      });

      if (employeesRepo) {
        const activeRoster = employeesRepo
          .listVisibleByCompany(input.companyId)
          .filter(
            (employee) =>
              employee.companyId === input.companyId &&
              !employee.isSystem &&
              employee.status !== 'archived' &&
              employee.status !== 'fired',
          )
          .sort((a, b) => a.name.localeCompare(b.name));
        pushBlock(blocks, countTokens, {
          id: `roster:${company.id}`,
          kind: 'company',
          priority: 'critical',
          title: 'Verified Active Roster',
          body: formatRosterBlock(activeRoster),
          sourceRefId: company.id,
          sourceLabel: 'active-roster',
          metadata: {
            count: activeRoster.length,
          },
        });
      }

      const ticket = thread.ticketId
        ? ticketsRepo.getById(thread.ticketId)
        : ticketsRepo.getByThreadId(thread.id);
      if (ticket) {
        // Only for those who work on the ticket. A proactive scan asks somebody who may not.
        const files =
          thread.kind === 'ticket'
            ? await readTicketFiles({ id: ticket.id, companyId: input.companyId })
            : null;
        pushBlock(blocks, countTokens, {
          id: `ticket:${ticket.id}`,
          kind: 'ticket',
          priority: 'critical',
          title: `Ticket ${ticket.title}`,
          body: formatTicketBlock(ticket, employeesRepo, files?.list),
          sourceRefId: ticket.id,
          sourceLabel: ticket.status,
          metadata: {
            priority: ticket.priority,
            assigneeId: ticket.assigneeId,
          },
        });
        // Behind the ticket and the conversation: those must not make room for a file.
        pushBlock(blocks, countTokens, {
          id: `ticket-files:${ticket.id}`,
          kind: 'ticket',
          priority: 'medium',
          title: 'Attached files',
          body: files?.texts ?? '',
          sourceRefId: null,
          sourceLabel: null,
          metadata: {},
        });
      }

      const companyProjects = projectsRepo.listByCompany(input.companyId);
      const goalsById = new Map<string, GoalRow | null>();
      const getGoal = (goalId: string | null): GoalRow | null => {
        if (!goalId) return null;
        if (!goalsById.has(goalId)) {
          goalsById.set(goalId, goalsRepo.getById(goalId));
        }
        return goalsById.get(goalId) ?? null;
      };

      const ticketProjectIds = new Set<string>();
      const relatedProjects = ticket
        ? companyProjects
            .filter((project) => {
              const isRelated = projectsRepo.listTickets(project.id).includes(ticket.id);
              if (isRelated) ticketProjectIds.add(project.id);
              return isRelated;
            })
            .slice(0, 2)
        : [];

      const assignedProjects = input.employeeId
        ? companyProjects
            .filter((project) => project.leadId === input.employeeId && isOpenProject(project))
            .sort(sortProjectsForContext)
            .slice(0, 3)
        : [];

      const queryMatchedProjects = includeProjectAreaSnapshot
        ? companyProjects
            .map((project) => ({
              project,
              score: rankProjectForContext(
                project,
                getGoal(project.goalId),
                recentProjectQueryTerms,
              ),
            }))
            .filter(({ score, project }) => score > 0 || isOpenProject(project))
            .sort((a, b) => b.score - a.score || sortProjectsForContext(a.project, b.project))
            .map(({ project }) => project)
            .slice(0, 4)
        : [];

      const selectedProjects = dedupeRowsById([
        ...relatedProjects,
        ...assignedProjects,
        ...queryMatchedProjects,
      ]).slice(0, 5);

      for (const project of selectedProjects) {
        const relationshipParts: string[] = [];
        if (ticketProjectIds.has(project.id) && ticket) {
          relationshipParts.push(`linked to current ticket "${ticket.title}"`);
        }
        if (input.employeeId && project.leadId === input.employeeId) {
          relationshipParts.push('assigned to current employee as project lead');
        }
        if (includeProjectAreaSnapshot && relationshipParts.length === 0) {
          relationshipParts.push('included from the current Projects area request');
        }
        pushBlock(blocks, countTokens, {
          id: `project:${project.id}`,
          kind: 'project',
          priority: 'high',
          title: `Project ${project.title}`,
          body: formatProjectBlock(project, relationshipParts.join('; '), employeesRepo),
          sourceRefId: project.id,
          sourceLabel: project.status,
          metadata: {
            goalId: project.goalId,
            leadId: project.leadId,
          },
        });
      }

      const relatedGoals = dedupeRowsById(
        selectedProjects
          .map((project) => getGoal(project.goalId))
          .filter((goal): goal is GoalRow => goal !== null),
      );

      const queryMatchedGoals =
        includeProjectAreaSnapshot && goalsRepo.listByCompany
          ? goalsRepo
              .listByCompany(input.companyId)
              .map((goal) => ({
                goal,
                score: scoreAgainstTerms(
                  [goal.title, goal.description, goal.status].join('\n'),
                  recentProjectQueryTerms,
                ),
              }))
              .filter(({ score, goal }) => score > 0 || goal.status === 'active')
              .sort(
                (a, b) =>
                  b.score - a.score ||
                  b.goal.updatedAt - a.goal.updatedAt ||
                  b.goal.createdAt - a.goal.createdAt,
              )
              .map(({ goal }) => goal)
              .slice(0, 3)
          : [];

      const selectedGoals = dedupeRowsById([...relatedGoals, ...queryMatchedGoals]).slice(0, 4);

      for (const goal of selectedGoals) {
        pushBlock(blocks, countTokens, {
          id: `goal:${goal.id}`,
          kind: 'goal',
          priority: 'medium',
          title: `Goal ${goal.title}`,
          body: formatGoalBlock(goal),
          sourceRefId: goal.id,
          sourceLabel: goal.status,
          metadata: {
            progressPct: goal.progressPct,
          },
        });
      }

      const pendingApprovals =
        approvalInboxService?.listItems({
          companyId: input.companyId,
          status: 'pending',
        }) ?? [];
      const relevantApprovalIds = new Set(checkpoint?.unresolvedApprovalRefs ?? []);
      const relevantApprovals = pendingApprovals
        .filter((item) => {
          if (relevantApprovalIds.has(item.id)) return true;
          if (ticket && item.subjectRefId === ticket.id) return true;
          if (selectedProjects.some((project) => project.id === item.subjectRefId)) return true;
          if (selectedGoals.some((goal) => goal.id === item.subjectRefId)) return true;
          return false;
        })
        .slice(0, 3);
      const approvalsToInclude =
        relevantApprovals.length > 0 ? relevantApprovals : pendingApprovals.slice(0, 1);

      for (const approval of approvalsToInclude) {
        pushBlock(blocks, countTokens, {
          id: `approval:${approval.id}`,
          kind: 'approval',
          priority: 'high',
          title: `Approval ${approval.kind}`,
          body: formatApprovalBlock(approval),
          sourceRefId: approval.id,
          sourceLabel: approval.status,
          metadata: {
            subjectRefKind: approval.subjectRefKind,
            subjectRefId: approval.subjectRefId,
          },
        });
      }

      const recentRoutineRuns =
        routineService?.listRuns({
          companyId: input.companyId,
          limit: 10,
        }) ?? [];
      const relevantRoutineRuns = recentRoutineRuns
        .filter((run) => (ticket ? run.ticketId === ticket.id : false))
        .slice(0, 2);
      const nameRoutine = (run: RoutineRun) =>
        deps.routinesRepo?.getById(run.routineId)?.name ?? 'without a name';
      for (const run of relevantRoutineRuns) {
        pushBlock(blocks, countTokens, {
          id: `routine:${run.id}`,
          kind: 'routine',
          priority: 'medium',
          title: `Routine Run ${nameRoutine(run)}`,
          body: formatRoutineRunBlock(run, nameRoutine(run)),
          sourceRefId: run.id,
          sourceLabel: run.status,
          metadata: {
            routineId: run.routineId,
            ticketId: run.ticketId,
          },
        });
      }

      const recentArtifacts =
        artifactService?.list({
          companyId: input.companyId,
          limit: 20,
        }) ?? [];
      const relevantArtifactIds = new Set(checkpoint?.activeArtifactRefs ?? []);
      const relevantArtifacts = recentArtifacts
        .filter((artifact) => {
          if (ticket && artifact.ticketId === ticket.id) return true;
          if (approvalsToInclude.some((approval) => artifact.approvalItemId === approval.id))
            return true;
          if (relevantArtifactIds.has(artifact.id)) return true;
          return false;
        })
        .slice(0, 3);
      const artifactsToInclude =
        relevantArtifacts.length > 0 ? relevantArtifacts : recentArtifacts.slice(0, 1);

      for (const artifact of artifactsToInclude) {
        pushBlock(blocks, countTokens, {
          id: `artifact:${artifact.id}`,
          kind: 'artifact',
          priority: 'low',
          title: `Artifact ${artifact.title}`,
          body: formatArtifactBlock(artifact),
          sourceRefId: artifact.id,
          sourceLabel: artifact.kind,
          metadata: {
            outcomeKind: artifact.outcomeKind,
            status: artifact.status,
          },
        });
      }

      const retrievalQueries: string[] = [];
      if (retrieveEvidence) {
        const recentUserMessages: RetrievalRecentMessage[] = recentTurns
          .filter(
            (turn): turn is (typeof recentTurns)[number] & { messageId: string } =>
              turn.role === 'user' && typeof turn.messageId === 'string',
          )
          .slice(-2)
          .map((turn) => ({
            id: turn.messageId,
            content: turn.content,
            sourceId: turn.messageId,
          }));
        if (recentUserMessages.length > 0) {
          const evidence = await findEvidence({
            companyId: input.companyId,
            recentMessages: recentUserMessages,
            excludeSourceIds: recentUserMessages.map((message) => message.sourceId),
            config: getRetrievalConfig?.() ?? DEFAULT_RETRIEVAL_CONFIG,
            countTokens,
          });
          retrievalQueries.push(...evidence.queries);
          for (const entry of evidence.entries) {
            pushBlock(blocks, countTokens, {
              id: `retrieval:${entry.sourceType}:${entry.sourceId}:${entry.chunkIndex}`,
              kind: 'retrieval',
              priority: 'low',
              title: `Retrieved ${entry.sourceType}`,
              body: formatEvidenceLine(entry),
              sourceRefId: entry.sourceId,
              sourceLabel: entry.sourceType,
              metadata: {
                chunkIndex: entry.chunkIndex,
                score: entry.score,
                reasons: entry.reasons,
              },
            });
          }
        }
      }

      blocks.sort(
        (a, b) =>
          blockPriorityRank(a.priority) - blockPriorityRank(b.priority) ||
          BLOCK_KIND_ORDER[a.kind] - BLOCK_KIND_ORDER[b.kind] ||
          a.title.localeCompare(b.title),
      );

      return {
        companyId: input.companyId,
        threadId: input.threadId,
        generatedAt: now(),
        recentTurns,
        blocks,
        retrievalQueries,
      };
    },
  };
}

export type ContextAssemblerService = ReturnType<typeof createContextAssemblerService>;
