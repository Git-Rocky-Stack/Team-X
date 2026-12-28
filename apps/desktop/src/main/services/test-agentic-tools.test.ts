/** The canned tool set of `NODE_ENV=test` must offer what production offers, or E2E tests another app. */

import type { Tool } from '@team-x/intelligence';
import { describe, expect, it } from 'vitest';

import { buildWriteSideTools } from './agentic-tools-write.js';
import type { AgenticToolsWriteDeps } from './planner-tools/deps.js';
import { createTestToolsForEmployee, createTestWriteSideTools } from './test-agentic-tools.js';

const READ_SIDE_NAMES = [
  'query_employees',
  'query_tickets',
  'query_projects',
  'query_meetings',
  'query_vault',
  'query_events',
];

const names = (tools: readonly Tool[]) => tools.map((tool) => tool.name);

/** Nothing is called while the tools are built. */
const production = buildWriteSideTools({} as AgenticToolsWriteDeps);

describe('createTestWriteSideTools', () => {
  it('offers the write-side tools of production, in the same order', () => {
    expect(names(createTestWriteSideTools())).toEqual(names(production));
  });

  it('accepts and refuses the same arguments as production', () => {
    const samples: Record<string, object> = {
      decompose_project: { brief: 'Ship it', maxSubtasks: 3 },
      delegate_subtask: { planId: 'p1', subtaskTitle: 'Write tests', assigneeId: 'e1' },
      review_deliverable: { ticketId: 't1', action: 'approve' },
    };
    const canned = createTestWriteSideTools();
    for (const [index, tool] of production.entries()) {
      const accepts = (args: unknown) =>
        [tool, canned[index]].map((t) => t?.schema.safeParse(args).success);
      const sample = samples[tool.name];
      expect(accepts(sample), tool.name).toEqual([true, true]);
      expect(accepts({}), tool.name).toEqual([false, false]);
      expect(accepts({ ...sample, extra: 1 }), tool.name).toEqual([false, false]);
    }
  });
});

describe('createTestToolsForEmployee', () => {
  it('gives every level the read-side and the write-side tools', () => {
    for (const level of ['system', 'officer', 'management', 'supervisor', 'lead', 'ic']) {
      const tools = createTestToolsForEmployee({
        companyId: 'co-1',
        employee: { id: 'emp-1', level, isSystem: level === 'system' },
      });
      expect(names(tools), level).toEqual([...READ_SIDE_NAMES, ...names(production)]);
    }
  });

  it('gives the copilot its insights instead of the write-side tools', () => {
    const tools = createTestToolsForEmployee({
      companyId: 'co-1',
      employee: { id: 'cop', level: 'system', isSystem: true, roleId: 'system-copilot' },
    });
    expect(names(tools)).toEqual([...READ_SIDE_NAMES, 'query_copilot_insights']);
  });
});
