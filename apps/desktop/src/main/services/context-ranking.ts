/** Which records go into the prompt context first, and which projects are worth including. */

import type {
  AssembledContextBlock,
  ContextBlockPriority,
  RunCheckpoint,
} from '@team-x/shared-types';

import type { GoalRow } from '../db/repos/goals.js';
import type { ProjectRow } from '../db/repos/projects.js';

export function checkpointPriority(checkpoint: RunCheckpoint): ContextBlockPriority {
  if (
    checkpoint.checkpointKind === 'approval-blocked' ||
    checkpoint.checkpointKind === 'budget-blocked'
  ) {
    return 'critical';
  }
  return 'high';
}

const PROJECT_QUERY_TERMS = [
  'project',
  'projects',
  'goal',
  'goals',
  'mrr',
  'revenue',
  'north star',
  'target',
  'targets',
];

const PROJECT_QUERY_STOP_WORDS = new Set([
  'about',
  'area',
  'current',
  'from',
  'into',
  'regarding',
  'review',
  'show',
  'tell',
  'the',
  'this',
  'with',
]);

export function shouldIncludeProjectAreaSnapshot(recentUserText: string): boolean {
  const normalized = recentUserText.toLowerCase();
  return PROJECT_QUERY_TERMS.some((term) => normalized.includes(term));
}

export function queryTerms(text: string): string[] {
  return Array.from(new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? [])).filter(
    (term) => term.length > 2 && !PROJECT_QUERY_STOP_WORDS.has(term),
  );
}

export function scoreAgainstTerms(text: string, terms: readonly string[]): number {
  const normalized = text.toLowerCase();
  let score = 0;
  for (const term of terms) {
    if (normalized.includes(term)) score += 1;
  }
  return score;
}

export function isOpenProject(project: ProjectRow): boolean {
  return !['archived', 'completed'].includes(project.status.toLowerCase());
}

export function rankProjectForContext(
  project: ProjectRow,
  goal: GoalRow | null,
  terms: readonly string[],
) {
  const searchable = [
    project.title,
    project.description,
    project.status,
    project.priority,
    goal?.title ?? '',
    goal?.description ?? '',
    goal?.status ?? '',
  ].join('\n');
  return scoreAgainstTerms(searchable, terms);
}

export function sortProjectsForContext(a: ProjectRow, b: ProjectRow): number {
  const aOpen = isOpenProject(a) ? 1 : 0;
  const bOpen = isOpenProject(b) ? 1 : 0;
  return bOpen - aOpen || b.updatedAt - a.updatedAt || b.createdAt - a.createdAt;
}

export function blockPriorityRank(priority: ContextBlockPriority): number {
  switch (priority) {
    case 'critical':
      return 0;
    case 'high':
      return 1;
    case 'medium':
      return 2;
    case 'low':
      return 3;
  }
}

export const BLOCK_KIND_ORDER: Record<AssembledContextBlock['kind'], number> = {
  ticket: 0,
  digest: 1,
  checkpoint: 2,
  project: 3,
  goal: 4,
  approval: 5,
  company: 6,
  routine: 7,
  artifact: 8,
  retrieval: 9,
};
