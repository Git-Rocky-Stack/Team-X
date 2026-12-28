/**
 * The write-side tools of the agentic loop: plan a project, delegate a piece
 * of it, review what came back. They are closures over the existing repos, not
 * MCP servers, and every change they make emits a bus event.
 *
 * Every employee gets all three. Who may actually plan is decided inside
 * `decompose_project`, from the "Who may plan" setting, and a delegation only
 * becomes a ticket once a person approves it in the inbox.
 */

import type { Tool } from '@team-x/intelligence';

import { buildDecomposeProjectTool } from './planner-tools/decompose-project.js';
import { buildDelegateSubtaskTool } from './planner-tools/delegate-subtask.js';
import type { AgenticToolsWriteDeps } from './planner-tools/deps.js';
import { buildReviewDeliverableTool } from './planner-tools/review-deliverable.js';

export function buildWriteSideTools(deps: AgenticToolsWriteDeps): readonly Tool[] {
  return [
    buildDecomposeProjectTool(deps),
    buildDelegateSubtaskTool(deps),
    buildReviewDeliverableTool(deps),
  ];
}
