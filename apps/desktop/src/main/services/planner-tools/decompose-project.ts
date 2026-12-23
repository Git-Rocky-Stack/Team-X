import type { Tool } from '@team-x/intelligence';
import {
  CAPABILITY_LIST,
  type Capability,
  type EventType,
  isCapability,
} from '@team-x/shared-types';
import { z } from 'zod';

import {
  type AgenticToolsWriteDeps,
  capabilitiesForEmployee,
  checkAborted,
  isApprovedLevel,
  newPlanId,
  plannerOf,
} from './deps.js';
import {
  SUBTASK_COMPLEXITIES,
  type SubtaskComplexity,
  type SubtaskHint,
  clamp01,
  deriveSubtaskType,
  scoreEmployee,
} from './scoring.js';

/** A single subtask in a proposed decomposition plan. */
export interface PlanSubtask {
  readonly title: string;
  readonly description: string;
  readonly assigneeId: string | null;
  readonly assigneeName: string | null;
  readonly assigneeScore: number;
  readonly complexity: SubtaskComplexity;
  readonly dependsOn: readonly number[];
  readonly depth: number;
}

/** Full plan returned by `decompose_project` — JSON-safe. */
export interface DecomposedPlan {
  readonly planId: string;
  readonly projectId: string | null;
  readonly goalId: string | null;
  readonly subtasks: readonly PlanSubtask[];
  readonly truncated: boolean;
}

const decomposeProjectSchema = z
  .object({
    brief: z.string().trim().min(1).max(8000),
    projectId: z.string().min(1).optional(),
    goalId: z.string().min(1).optional(),
    /** Caller-supplied subtask-type hint (drives role-fit weighting). */
    subtaskType: z.string().trim().min(1).optional(),
    /** Hard cap override — clamped to `planner_max_tickets`. */
    maxSubtasks: z.number().int().positive().optional(),
    /** Nesting depth for the proposed subtree — clamped to `planner_max_depth`. */
    depth: z.number().int().nonnegative().optional(),
  })
  .strict();

type DecomposeArgs = z.infer<typeof decomposeProjectSchema>;

/**
 * Parse the LLM's decomposition response into a structured subtask list.
 * The provider call returns one JSON object per subtask, one per line, OR
 * a top-level JSON array. Either shape parses; malformed lines are skipped.
 *
 * Schema per subtask: `{ title: string, description?: string, complexity?: 'S'|'M'|'L', dependsOn?: number[], requiredCapabilities?: Capability[] }`.
 */
function parseDecomposition(raw: string): Array<{
  title: string;
  description: string;
  complexity: SubtaskComplexity;
  dependsOn: number[];
  requiredCapabilities: Capability[];
}> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return [];
  const collected: Array<{
    title: string;
    description: string;
    complexity: SubtaskComplexity;
    dependsOn: number[];
    requiredCapabilities: Capability[];
  }> = [];

  const candidates: unknown[] = [];
  // Try JSON array first.
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) candidates.push(...parsed);
    } catch {
      // fall through to per-line
    }
  }
  // Per-line JSON-objects fallback.
  if (candidates.length === 0) {
    for (const line of trimmed.split(/\r?\n/)) {
      const l = line.trim();
      if (l.length === 0) continue;
      if (!l.startsWith('{')) continue;
      try {
        candidates.push(JSON.parse(l));
      } catch {
        // skip malformed line
      }
    }
  }

  for (const raw of candidates) {
    if (raw === null || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    if (title.length === 0) continue;
    const description = typeof obj.description === 'string' ? obj.description.trim() : '';
    const complexityRaw = typeof obj.complexity === 'string' ? obj.complexity.toUpperCase() : 'M';
    const complexity: SubtaskComplexity = SUBTASK_COMPLEXITIES.includes(
      complexityRaw as SubtaskComplexity,
    )
      ? (complexityRaw as SubtaskComplexity)
      : 'M';
    const dependsOnRaw = Array.isArray(obj.dependsOn) ? obj.dependsOn : [];
    const dependsOn: number[] = [];
    for (const d of dependsOnRaw) {
      if (typeof d === 'number' && Number.isInteger(d) && d >= 0) {
        dependsOn.push(d);
      }
    }
    const requiredCapabilitiesRaw = Array.isArray(obj.requiredCapabilities)
      ? obj.requiredCapabilities
      : [];
    const requiredCapabilities: Capability[] = [];
    for (const rawCapability of requiredCapabilitiesRaw) {
      if (isCapability(rawCapability) && !requiredCapabilities.includes(rawCapability)) {
        requiredCapabilities.push(rawCapability);
      }
    }

    collected.push({ title, description, complexity, dependsOn, requiredCapabilities });
  }

  return collected;
}

export function buildDecomposeProjectTool(
  deps: AgenticToolsWriteDeps,
): Tool<DecomposeArgs, DecomposedPlan | { error: string; reason: string }> {
  return {
    name: 'decompose_project',
    description:
      'Propose a ticket tree for a project brief. Required: `brief` (free-text). ' +
      'Optional: `projectId` (existing project to link tickets to), `goalId` ' +
      '(parent goal), `subtaskType` (design|implement|review|test|deploy|' +
      'document|research — drives role-fit), `maxSubtasks` (clamped to ' +
      '`planner_max_tickets`), `depth` (clamped to `planner_max_depth`). ' +
      'Returns `{planId, subtasks: [{title, description, assigneeId, ' +
      'assigneeName, assigneeScore, complexity, dependsOn, depth}], truncated}`. ' +
      'Subtask assignees are scored deterministically — same brief + same team = ' +
      'same plan. Emits `plan.proposed`. Does NOT create tickets — callers must ' +
      'follow up with `delegate_subtask` per accepted subtask.',
    schema: decomposeProjectSchema,
    async execute(args, ctx) {
      checkAborted(ctx);
      const planner = plannerOf(deps);

      // Depth gate.
      const requestedDepth = args.depth ?? 0;
      if (requestedDepth >= planner.maxDepth) {
        return {
          error: 'planner_max_depth_exceeded',
          reason: `Requested depth ${requestedDepth} ≥ planner_max_depth (${planner.maxDepth}). Decomposition refused.`,
        };
      }

      // Approval level gate (defense in depth on top of registry-construction gating).
      const actor = deps.employeesRepo.getById(deps.actorId);
      const actorLevel = actor?.level ?? 'ic';
      if (!isApprovedLevel(actorLevel, planner)) {
        return {
          error: 'planner_approval_level_blocked',
          reason: `Actor level "${actorLevel}" below planner_approval_level "${planner.approvalLevel}". Decomposition refused.`,
        };
      }

      // Tickets cap.
      const requestedMax = args.maxSubtasks ?? planner.maxTickets;
      const maxSubtasks = Math.min(requestedMax, planner.maxTickets);

      // Build the candidate roster — every visible employee in this company.
      const allEmployees = deps.employeesRepo
        .listByCompany(deps.companyId)
        .filter((e) => !e.isSystem && e.status !== 'archived' && e.status !== 'fired');
      if (allEmployees.length === 0) {
        return {
          error: 'no_eligible_employees',
          reason: 'No non-system, non-archived employees available for assignment.',
        };
      }

      // Provider call — single inner LLM dispatch.
      const system = `You are a Project Decomposition planner. Given a project brief, propose up to ${maxSubtasks} subtasks. Output a JSON array; each element must have: \`title\` (string <= 280 chars), \`description\` (string <= 2000 chars), \`complexity\` (one of "S"|"M"|"L"), \`dependsOn\` (array of zero-based indices into the same array, no cycles), \`requiredCapabilities\` (array of capability enum strings, optional but preferred). Allowed capabilities: ${CAPABILITY_LIST.join(', ')}. Output JSON only - no prose, no markdown.`;
      const provider = await deps.providerComplete({
        system,
        messages: [
          {
            role: 'user',
            content: `Brief:\n${args.brief}\n\nMax subtasks: ${maxSubtasks}.`,
          },
        ],
        signal: ctx.signal,
      });
      checkAborted(ctx);

      const parsedSubtasks = parseDecomposition(provider.text);
      const truncated = parsedSubtasks.length > maxSubtasks;
      const acceptedRaw = parsedSubtasks.slice(0, maxSubtasks);

      // Score every employee against every subtask deterministically.
      const subtasks: PlanSubtask[] = acceptedRaw.map((raw) => {
        const hint: SubtaskHint = {
          title: raw.title,
          type: args.subtaskType ?? deriveSubtaskType(raw.title),
          complexity: raw.complexity,
          requiredCapabilities: raw.requiredCapabilities,
        };
        let bestId: string | null = null;
        let bestName: string | null = null;
        let bestScore = -1;
        for (const e of allEmployees) {
          const candidate = scoreEmployee(
            {
              id: e.id,
              name: e.name,
              title: e.title,
              level: e.level,
              status: e.status,
              isSystem: e.isSystem,
              capabilities: capabilitiesForEmployee(deps, e),
            },
            hint,
            {
              openTicketCount: deps.workload.openTicketCount(e.id),
              inMeeting: deps.workload.inMeeting(e.id),
              avgCompletionMs: deps.workload.avgCompletionMs(e.id, hint.type ?? 'implement'),
              loadDenominator: planner.loadDenominator,
              pastPerformanceCeilingMs: planner.pastPerformanceCeilingMs,
            },
          );
          if (candidate > bestScore) {
            bestScore = candidate;
            bestId = e.id;
            bestName = e.name;
          }
        }
        return {
          title: raw.title,
          description: raw.description,
          assigneeId: bestId,
          assigneeName: bestName,
          assigneeScore: clamp01(bestScore < 0 ? 0 : bestScore),
          complexity: raw.complexity,
          dependsOn: Object.freeze(raw.dependsOn) as readonly number[],
          depth: requestedDepth,
        };
      });

      const planId = newPlanId(deps);
      const plan: DecomposedPlan = {
        planId,
        projectId: args.projectId ?? null,
        goalId: args.goalId ?? null,
        subtasks: Object.freeze(subtasks) as readonly PlanSubtask[],
        truncated,
      };

      // Emit bus event — actorKind defaults to `'agent'` for tool invocations.
      try {
        deps.bus.emit({
          type: 'plan.proposed' satisfies EventType,
          companyId: deps.companyId,
          actorId: deps.actorId,
          actorKind: deps.actorKind ?? 'agent',
          payload: {
            planId,
            projectId: plan.projectId,
            goalId: plan.goalId,
            subtaskCount: subtasks.length,
            truncated,
            subtasks: subtasks.map((s) => ({
              title: s.title,
              assigneeId: s.assigneeId,
              assigneeName: s.assigneeName,
              complexity: s.complexity,
              dependsOn: [...s.dependsOn],
            })),
          },
        });
      } catch {
        // Bus emit failures are non-fatal — the loop transcript is the SoT.
      }

      return plan;
    },
  };
}
