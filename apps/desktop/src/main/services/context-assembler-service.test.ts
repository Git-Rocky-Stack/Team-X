import type {
  ApprovalItem,
  ArtifactRecord,
  RoutineRun,
  RunCheckpoint,
  ThreadDigest,
} from '@team-x/shared-types';
import { describe, expect, it, vi } from 'vitest';

import type { MessageRow } from '../db/repos/messages.js';
import { makeCompanyRow, makeEmployeeRow } from '../test-utils/rows.js';

import { createContextAssemblerService } from './context-assembler-service.js';
import type { RetrievalEvidencePack } from './retrieval-orchestrator.js';

/** A message somebody wrote in `thread-1`, without tool calls. */
function makeMessageRow(
  row: Pick<MessageRow, 'id' | 'authorId' | 'authorKind' | 'content' | 'createdAt'>,
): MessageRow {
  return {
    threadId: 'thread-1',
    toolCallsJson: null,
    parentId: null,
    isAgentInitiated: false,
    ...row,
  };
}

describe('context assembler service', () => {
  it('assembles recent turns, operational blocks, and retrieval evidence for one thread', async () => {
    const digest: ThreadDigest = {
      id: 'digest-1',
      companyId: 'company-1',
      threadId: 'thread-1',
      summary: 'Condensed mission digest',
      pinnedFacts: [{ id: 'fact-1', fact: 'Iris owns executive approvals', sourceMessageId: null }],
      lastSummarizedMessageId: 'message-1',
      estimatedTokens: 120,
      freshness: 'fresh',
      createdAt: 10,
      updatedAt: 11,
    };
    const checkpoint: RunCheckpoint = {
      id: 'checkpoint-1',
      companyId: 'company-1',
      threadId: 'thread-1',
      runId: 'run-1',
      employeeId: 'employee-1',
      checkpointKind: 'approval-blocked',
      objective: 'Ship the launch plan',
      progressSummary: 'Draft is complete and waiting on approval.',
      blockers: [{ kind: 'approval', refId: 'approval-1', summary: 'Awaiting publish approval' }],
      nextAction: 'Resume once the approval clears.',
      activeArtifactRefs: ['artifact-1'],
      unresolvedApprovalRefs: ['approval-1'],
      resumeOrigin: null,
      createdAt: 12,
    };
    const approval: ApprovalItem = {
      id: 'approval-1',
      companyId: 'company-1',
      kind: 'budget-exception',
      summary: 'Needs extra spend to finish launch support',
      status: 'pending',
      priority: 'high',
      requestedByOperatorId: null,
      requestedByEmployeeId: 'employee-1',
      subjectRefKind: 'budget-policy',
      subjectRefId: 'budget-policy-1',
      payload: null,
      createdAt: 13,
      resolvedAt: null,
      latestDecision: null,
    };
    const routineRun: RoutineRun = {
      id: 'routine-run-1',
      companyId: 'company-1',
      routineId: 'routine-1',
      ticketId: 'ticket-1',
      status: 'success',
      reason: 'scheduled',
      workKind: 'ticket',
      scheduledFor: 14,
      startedAt: 14,
      finishedAt: 15,
      message: 'Launch review generated a status report.',
      errorMessage: null,
    };
    const artifact: ArtifactRecord = {
      id: 'artifact-1',
      companyId: 'company-1',
      title: 'Launch Report',
      kind: 'ticket-output',
      outcomeKind: 'report-generated',
      status: 'ready',
      summary: 'A concise report for the launch checkpoint.',
      sourceKind: 'routine-run',
      sourceRefId: 'routine-run-1',
      uri: 'vault://artifact-1',
      ticketId: 'ticket-1',
      fileId: null,
      approvalItemId: 'approval-1',
      approvalDecisionId: null,
      preview: null,
      createdByEmployeeId: 'employee-1',
      createdByRoutineId: 'routine-1',
      approvedByOperatorId: null,
      createdAt: 16,
      updatedAt: 16,
    };
    const retrieveEvidence = vi.fn(
      async (): Promise<RetrievalEvidencePack> => ({
        queries: ['launch plan'],
        entries: [
          {
            sourceType: 'ticket',
            sourceId: 'ticket-77',
            chunkIndex: 0,
            contentText: 'Ticket 77 captures the original launch plan milestones.',
            score: 0.91,
            reasons: ['vector:launch plan'],
          },
        ],
      }),
    );

    const service = createContextAssemblerService({
      readTicketFiles: async () => null,
      companiesRepo: {
        getById: vi.fn(() =>
          makeCompanyRow({
            id: 'company-1',
            name: 'Alpha',
            slug: 'alpha',
            settingsJson: JSON.stringify({
              mission: 'Launch Team-X cleanly.',
              hq: 'Remote',
            }),
          }),
        ),
      },
      threadsRepo: {
        getById: vi.fn(() => ({
          id: 'thread-1',
          companyId: 'company-1',
          kind: 'ticket',
          subject: 'Launch thread',
          createdBy: 'rocky',
          createdAt: 2,
          lastMessageAt: 9,
          ticketId: 'ticket-1',
        })),
      },
      messagesRepo: {
        listStanding: vi.fn(() => [
          makeMessageRow({
            id: 'message-1',
            authorId: 'rocky',
            authorKind: 'user',
            content: 'Please finish the launch plan.',
            createdAt: 3,
          }),
          makeMessageRow({
            id: 'message-2',
            authorId: 'employee-1',
            authorKind: 'employee',
            content: "I couldn't complete that reply. Provider returned no assistant text.",
            createdAt: 4,
          }),
          makeMessageRow({
            id: 'message-3',
            authorId: 'employee-1',
            authorKind: 'employee',
            content: 'I drafted the launch plan and need approval.',
            createdAt: 5,
          }),
        ]),
      },
      ticketsRepo: {
        getById: vi.fn(() => ({
          id: 'ticket-1',
          companyId: 'company-1',
          title: 'Launch Plan',
          description: 'Finalize the launch plan and publish it.',
          priority: 'high',
          status: 'in-progress',
          assigneeId: 'employee-1',
          reporterId: 'rocky',
          reporterKind: 'user',
          threadId: 'thread-1',
          goalId: null,
          parentTicketId: null,
          labelsJson: JSON.stringify(['launch', 'marketing']),
          dependenciesJson: '[]',
          slaHours: null,
          dueAt: null,
          createdAt: 6,
          updatedAt: 6,
          closedAt: null,
        })),
        getByThreadId: vi.fn(() => null),
      },
      projectsRepo: {
        listByCompany: vi.fn(() => [
          {
            id: 'project-1',
            companyId: 'company-1',
            goalId: 'goal-1',
            title: 'Launch Readiness',
            description: 'Everything required for the public launch.',
            status: 'active',
            priority: 'high',
            leadId: 'employee-2',
            targetDate: null,
            createdAt: 7,
            updatedAt: 7,
          },
        ]),
        listTickets: vi.fn(() => ['ticket-1']),
      },
      goalsRepo: {
        getById: vi.fn(() => ({
          id: 'goal-1',
          companyId: 'company-1',
          title: 'Ship the launch motion',
          description: 'Coordinate launch deliverables.',
          status: 'active',
          progressPct: 72,
          targetDate: null,
          createdAt: 8,
          updatedAt: 8,
        })),
      },
      threadDigestService: {
        getLatest: vi.fn(() => digest),
      },
      runCheckpointService: {
        getLatest: vi.fn(() => checkpoint),
      },
      approvalInboxService: {
        listItems: vi.fn(() => [approval]),
      },
      routineService: {
        listRuns: vi.fn(() => [routineRun]),
      },
      routinesRepo: { getById: vi.fn(() => ({ name: 'Morning triage' })) },
      artifactService: {
        list: vi.fn(() => [artifact]),
      },
      retrieveEvidence,
      getRetrievalConfig: () => ({
        topK: 4,
        threshold: 0.7,
        maxTokens: 400,
        maxQueries: 2,
        maxPerSourceType: 2,
      }),
      countTokens: (text) => Math.max(1, Math.ceil(text.length / 5)),
      now: () => 99,
    });

    const result = await service.assembleThreadContext({
      companyId: 'company-1',
      threadId: 'thread-1',
      recentTurnLimit: 5,
    });

    expect(result.generatedAt).toBe(99);
    expect(result.recentTurns.map((turn) => turn.messageId)).toEqual(['message-1', 'message-3']);
    expect(result.blocks.map((block) => block.kind)).toEqual(
      expect.arrayContaining([
        'ticket',
        'checkpoint',
        'digest',
        'project',
        'goal',
        'approval',
        'company',
        'routine',
        'artifact',
        'retrieval',
      ]),
    );
    const titles = Object.fromEntries(result.blocks.map((block) => [block.kind, block.title]));
    expect(titles).toMatchObject({
      ticket: 'Ticket Launch Plan',
      routine: 'Routine Run Morning triage',
      retrieval: 'Retrieved ticket',
    });
    // The model still needs the id to act on the ticket.
    expect(result.blocks.find((block) => block.kind === 'ticket')?.body).toContain('Id: ticket-1');
    expect(result.blocks.find((block) => block.kind === 'project')?.body).toContain(
      'linked to current ticket "Launch Plan"',
    );
    expect(result.retrievalQueries).toEqual(['launch plan']);
    expect(retrieveEvidence).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 'company-1',
        recentMessages: [
          {
            id: 'message-1',
            content: 'Please finish the launch plan.',
            sourceId: 'message-1',
          },
        ],
      }),
    );
  });

  it('includes assigned project and goal context for a direct employee chat', async () => {
    const iris = makeEmployeeRow({
      id: 'iris',
      companyId: 'company-1',
      roleId: 'role_ceo',
      level: 'officer',
      name: 'Iris Kovač',
      title: 'CEO',
    });
    const service = createContextAssemblerService({
      readTicketFiles: async () => null,
      companiesRepo: {
        getById: vi.fn(() =>
          makeCompanyRow({
            id: 'company-1',
            name: 'Alpha',
            slug: 'alpha',
            settingsJson: JSON.stringify({ mission: 'Reach durable revenue.' }),
          }),
        ),
      },
      threadsRepo: {
        getById: vi.fn(() => ({
          id: 'thread-1',
          companyId: 'company-1',
          kind: 'dm',
          subject: null,
          createdBy: 'rocky',
          createdAt: 2,
          lastMessageAt: 9,
          ticketId: null,
        })),
      },
      messagesRepo: {
        listStanding: vi.fn(() => [
          makeMessageRow({
            id: 'message-1',
            authorId: 'rocky',
            authorKind: 'user',
            content: 'Review the projects area regarding MRR goals.',
            createdAt: 3,
          }),
        ]),
      },
      employeesRepo: {
        getById: vi.fn((id: string) => (id === 'iris' ? iris : null)),
        listVisibleByCompany: vi.fn(() => [iris]),
      },
      ticketsRepo: {
        getById: vi.fn(() => null),
        getByThreadId: vi.fn(() => null),
      },
      projectsRepo: {
        listByCompany: vi.fn(() => [
          {
            id: 'project-mrr',
            companyId: 'company-1',
            goalId: 'goal-mrr',
            title: 'MRR Expansion Review',
            description:
              'Assess whether the monthly recurring revenue target is aggressive enough.',
            status: 'active',
            priority: 'high',
            leadId: 'iris',
            targetDate: Date.UTC(2026, 5, 30),
            createdAt: 7,
            updatedAt: 8,
          },
          {
            id: 'project-ops',
            companyId: 'company-1',
            goalId: null,
            title: 'Operations Cleanup',
            description: 'Reduce manual process drag.',
            status: 'planning',
            priority: 'medium',
            leadId: 'rySeyONsAP-ZRrwziHMfE',
            targetDate: null,
            createdAt: 6,
            updatedAt: 6,
          },
        ]),
        listTickets: vi.fn(() => []),
      },
      goalsRepo: {
        getById: vi.fn((id: string) =>
          id === 'goal-mrr'
            ? {
                id: 'goal-mrr',
                companyId: 'company-1',
                title: 'Raise MRR to $50K',
                description: 'North Star revenue target for the current growth push.',
                status: 'active',
                progressPct: 35,
                targetDate: Date.UTC(2026, 6, 31),
                createdAt: 4,
                updatedAt: 5,
              }
            : null,
        ),
        listByCompany: vi.fn(() => [
          {
            id: 'goal-mrr',
            companyId: 'company-1',
            title: 'Raise MRR to $50K',
            description: 'North Star revenue target for the current growth push.',
            status: 'active',
            progressPct: 35,
            targetDate: Date.UTC(2026, 6, 31),
            createdAt: 4,
            updatedAt: 5,
          },
        ]),
      },
      threadDigestService: {
        getLatest: vi.fn(() => null),
      },
      runCheckpointService: {
        getLatest: vi.fn(() => null),
      },
      countTokens: (text) => Math.max(1, Math.ceil(text.length / 5)),
      now: () => 99,
    });

    const result = await service.assembleThreadContext({
      companyId: 'company-1',
      threadId: 'thread-1',
      employeeId: 'iris',
    });

    const projectBlock = result.blocks.find((block) => block.id === 'project:project-mrr');
    const staleLeadProjectBlock = result.blocks.find((block) => block.id === 'project:project-ops');
    const goalBlock = result.blocks.find((block) => block.id === 'goal:goal-mrr');
    const rosterBlock = result.blocks.find((block) => block.id === 'roster:company-1');

    expect(projectBlock?.body).toContain('Relationship: assigned to current employee');
    expect(projectBlock?.body).toContain('MRR Expansion Review');
    expect(projectBlock?.body).toContain('Lead: Iris Kovač (CEO)');
    expect(projectBlock?.body).toContain('Target date: 2026-06-30');
    expect(staleLeadProjectBlock?.body).toContain(
      'Lead: unassigned (stored employee id is not in the active roster)',
    );
    expect(staleLeadProjectBlock?.body).not.toContain('rySeyONsAP-ZRrwziHMfE');
    expect(rosterBlock?.body).toContain('Iris Kovač (CEO, officer)');
    expect(rosterBlock?.body).toContain('id: iris');
    expect(goalBlock?.body).toContain('Raise MRR to $50K');
    expect(goalBlock?.body).toContain('Progress: 35%');
  });

  it('keeps the rest of the context when the search for evidence fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const service = createContextAssemblerService({
      readTicketFiles: async () => null,
      companiesRepo: { getById: () => makeCompanyRow({ id: 'company-1', name: 'Alpha' }) },
      threadsRepo: {
        getById: () => ({
          id: 'thread-1',
          companyId: 'company-1',
          kind: 'dm',
          subject: null,
          createdBy: 'human',
          createdAt: 1,
          lastMessageAt: 1,
          ticketId: null,
        }),
      },
      messagesRepo: {
        listStanding: () => [
          makeMessageRow({
            id: 'message-1',
            authorId: 'human',
            authorKind: 'user',
            content: 'What is blocking the launch?',
            createdAt: 1,
          }),
        ],
      },
      ticketsRepo: { getById: () => null, getByThreadId: () => null },
      projectsRepo: { listByCompany: () => [], listTickets: () => [] },
      goalsRepo: { getById: () => null },
      threadDigestService: { getLatest: () => null },
      runCheckpointService: { getLatest: () => null },
      retrieveEvidence: async () => {
        throw new Error('database is locked');
      },
    });

    const result = await service.assembleThreadContext({
      companyId: 'company-1',
      threadId: 'thread-1',
    });

    expect(result.recentTurns.map((turn) => turn.messageId)).toEqual(['message-1']);
    expect(result.blocks.map((block) => block.kind)).toEqual(['company']);
    expect(result.retrievalQueries).toEqual([]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('retrieval failed'),
      expect.any(Error),
    );
  });
});
