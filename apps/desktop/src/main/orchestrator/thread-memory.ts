/**
 * What a conversation remembers between turns: the context packed for the next
 * one, the checkpoint each turn leaves, and the digest of older messages.
 * Checkpoints and digests are extras, so writing one never fails a turn.
 */

import type { StreamMessage } from '@team-x/provider-router';
import type { RunCheckpointBlocker, RunCheckpointResumeOrigin } from '@team-x/shared-types';
import { MEMORY_TARGET_TOKEN_BUDGET_OPTIONS } from '@team-x/shared-types';

import type { MessageRow } from '../db/repos/messages.js';
import { TaskTooLongError } from '../services/context-packer-service.js';

import type { BuildOrchestratorOptions } from './contracts.js';
import {
  ContextPreparationError,
  appendPackedContext,
  collectPackedRefs,
  deriveObjectiveFromRows,
  estimateMessageTokens,
  packedTurnToStreamMessage,
  summarizeDigest,
} from './turn-context.js';

export type ThreadMemoryDeps = Pick<
  BuildOrchestratorOptions,
  | 'contextAssemblerService'
  | 'contextPackerService'
  | 'threadDigestService'
  | 'runCheckpointService'
  | 'contextTargetTokenBudget'
  | 'contextRecentTurnLimit'
  | 'getContextMemorySettings'
  | 'now'
>;

interface PackedContextSummary {
  usedTokens: number;
  includedBlocks: Array<{ kind: string; sourceRefId: string | null }>;
  resumeOrigin: RunCheckpointResumeOrigin | null;
}

export interface TurnContext {
  system: string;
  messages: StreamMessage[];
  packedContext: PackedContextSummary | null;
}

export function createThreadMemory(deps: ThreadMemoryDeps) {
  const {
    contextAssemblerService,
    contextPackerService,
    threadDigestService,
    runCheckpointService,
    contextTargetTokenBudget,
    contextRecentTurnLimit,
    getContextMemorySettings,
    now = Date.now,
  } = deps;

  async function prepareExecutionContext(args: {
    companyId: string;
    threadId: string;
    employeeId: string;
    system: string;
    rawHistory: StreamMessage[];
    mode: 'chat' | 'agent-reply';
    conversation: MessageRow[];
    /** The message that the turn answers. */
    taskMessageId: string;
    /** Whether the model reads that message. In a meeting it reads a prompt made for its turn. */
    readsTask: boolean;
  }): Promise<TurnContext> {
    if (!contextAssemblerService || !contextPackerService) {
      return {
        system: args.system,
        messages: args.rawHistory,
        packedContext: null,
      };
    }

    // Read per turn — Settings → Memory changes apply to the next turn.
    const memorySettings = getContextMemorySettings?.() ?? {};
    const targetTokenBudget =
      memorySettings.targetTokenBudget ??
      contextTargetTokenBudget ??
      MEMORY_TARGET_TOKEN_BUDGET_OPTIONS[1];
    const recentTurnLimit = memorySettings.recentTurnLimit ?? contextRecentTurnLimit;

    try {
      const assembled = await contextAssemblerService.assembleThreadContext({
        companyId: args.companyId,
        threadId: args.threadId,
        employeeId: args.employeeId,
        recentTurnLimit,
        conversation: args.conversation,
        taskMessageId: args.taskMessageId,
      });
      const packed = contextPackerService.packContext({
        context: assembled,
        targetTokenBudget,
        ...(args.readsTask ? { taskMessageId: args.taskMessageId } : {}),
      });
      return {
        system: appendPackedContext(args.system, packed.systemAddendum),
        messages: packed.packedTurns.map((turn) =>
          packedTurnToStreamMessage(
            turn,
            args.mode === 'agent-reply' ? args.employeeId : undefined,
          ),
        ),
        packedContext: {
          usedTokens: packed.usedTokens,
          includedBlocks: packed.includedBlocks.map((block) => ({
            kind: block.kind,
            sourceRefId: block.sourceRefId,
          })),
          resumeOrigin: packed.resumeOrigin,
        },
      };
    } catch (err) {
      if (err instanceof TaskTooLongError) throw err;
      const rawHistoryTokens = estimateMessageTokens(args.rawHistory);
      if (rawHistoryTokens > targetTokenBudget) {
        throw new ContextPreparationError(
          `[orchestrator] minimum viable packed context could not be assembled and raw history requires about ${rawHistoryTokens} tokens, exceeding the ${targetTokenBudget}-token target`,
        );
      }
      console.warn('[orchestrator] context packing failed, falling back to raw history:', err);
      return {
        system: args.system,
        messages: args.rawHistory,
        packedContext: null,
      };
    }
  }

  function recordRunCheckpoint(args: {
    companyId: string;
    threadId: string;
    employeeId: string;
    /** What the turn was asked. */
    messageId: string;
    rows: MessageRow[];
    packedContext: PackedContextSummary | null;
    runId?: string | null;
    checkpointKind: 'completion' | 'stopped' | 'timeout' | 'approval-blocked' | 'budget-blocked';
    progressSummary: string;
    blockers?: RunCheckpointBlocker[];
    nextAction?: string | null;
    activeArtifactRefs?: string[];
    unresolvedApprovalRefs?: string[];
    resumeOrigin?: RunCheckpointResumeOrigin | null;
  }): void {
    if (!runCheckpointService) return;
    try {
      const activeArtifactRefs = new Set(args.activeArtifactRefs ?? []);
      for (const ref of collectPackedRefs(args.packedContext, 'artifact')) {
        activeArtifactRefs.add(ref);
      }
      const unresolvedApprovalRefs = new Set(args.unresolvedApprovalRefs ?? []);
      for (const ref of collectPackedRefs(args.packedContext, 'approval')) {
        unresolvedApprovalRefs.add(ref);
      }
      runCheckpointService.createCheckpoint({
        companyId: args.companyId,
        threadId: args.threadId,
        runId: args.runId ?? null,
        employeeId: args.employeeId,
        messageId: args.messageId,
        checkpointKind: args.checkpointKind,
        objective: deriveObjectiveFromRows(args.rows, args.employeeId),
        progressSummary: args.progressSummary,
        blockers: args.blockers ?? [],
        nextAction: args.nextAction ?? null,
        activeArtifactRefs: [...activeArtifactRefs],
        unresolvedApprovalRefs: [...unresolvedApprovalRefs],
        resumeOrigin: args.resumeOrigin ?? args.packedContext?.resumeOrigin ?? null,
        createdAt: now(),
      });
    } catch (err) {
      console.warn('[orchestrator] failed to persist run checkpoint:', err);
    }
  }

  function refreshThreadDigest(args: {
    companyId: string;
    threadId: string;
    employeeId: string;
    threadSubject: string | null;
    rows: MessageRow[];
    packedContext: PackedContextSummary | null;
  }): void {
    if (!threadDigestService) return;
    try {
      const latest = threadDigestService.getLatest({
        companyId: args.companyId,
        threadId: args.threadId,
      });
      if (
        latest &&
        !threadDigestService.shouldRefresh({ companyId: args.companyId, threadId: args.threadId })
      ) {
        return;
      }
      threadDigestService.upsertDigest({
        companyId: args.companyId,
        threadId: args.threadId,
        summary: summarizeDigest(args.rows, args.employeeId, args.threadSubject),
        pinnedFacts: latest?.pinnedFacts ?? [],
        lastSummarizedMessageId: args.rows.at(-1)?.id ?? null,
        estimatedTokens: args.packedContext?.usedTokens ?? 0,
        freshness: 'fresh',
      });
    } catch (err) {
      console.warn('[orchestrator] failed to refresh thread digest:', err);
    }
  }

  return { prepareExecutionContext, recordRunCheckpoint, refreshThreadDigest };
}

export type ThreadMemory = ReturnType<typeof createThreadMemory>;
