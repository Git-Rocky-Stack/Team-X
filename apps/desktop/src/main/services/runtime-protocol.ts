/** What Team-X sends to an external runtime, and how it reads the answer. */

import type { StreamMessage, StreamUsage } from '@team-x/provider-router';
import type { RuntimeProfile } from '@team-x/shared-types';

import type { EmployeeRow } from '../db/repos/employees.js';

import type { RuntimeWorkspacePaths } from './runtime-workspace-service.js';

export interface RuntimeInvocationPayload {
  version: 'team-x-runtime-v1';
  runtimeProfileId: string;
  runtimeKind: RuntimeProfile['kind'];
  runtimeName: string;
  employee: {
    id: string;
    companyId: string;
    name: string;
    title: string;
  };
  system: string;
  messages: StreamMessage[];
  prompt: string;
  maxSteps: number;
  toolNames: string[];
  workspace: RuntimeWorkspacePaths | null;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function buildPrompt(system: string, messages: StreamMessage[]): string {
  const history = messages
    .map((message) => `${message.role.toUpperCase()}\n${message.content}`)
    .join('\n\n');
  return `SYSTEM\n${system}\n\nMESSAGES\n${history}`.trim();
}

export function buildInvocationPayload(args: {
  employee: EmployeeRow;
  profile: RuntimeProfile;
  system: string;
  messages: StreamMessage[];
  maxSteps: number;
  tools?: Record<string, unknown>;
  workspace?: RuntimeWorkspacePaths | null;
}): RuntimeInvocationPayload {
  return {
    version: 'team-x-runtime-v1',
    runtimeProfileId: args.profile.id,
    runtimeKind: args.profile.kind,
    runtimeName: args.profile.name,
    employee: {
      id: args.employee.id,
      companyId: args.employee.companyId,
      name: args.employee.name,
      title: args.employee.title,
    },
    system: args.system,
    messages: args.messages,
    prompt: buildPrompt(args.system, args.messages),
    maxSteps: args.maxSteps,
    toolNames: Object.keys(args.tools ?? {}),
    workspace: args.workspace ?? null,
  };
}

function extractTextFromJson(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  for (const key of ['text', 'message', 'content', 'response']) {
    const candidate = extractTextFromJson(record[key]);
    if (candidate) return candidate;
  }
  if (Array.isArray(record.choices)) {
    for (const choice of record.choices) {
      const candidate = extractTextFromJson(choice);
      if (candidate) return candidate;
    }
  }
  if (Array.isArray(record.messages)) {
    for (const message of record.messages) {
      const candidate = extractTextFromJson(message);
      if (candidate) return candidate;
    }
  }
  return null;
}

/** What the runtime reports about its own work. A part that is missing or unusable is left out. */
function extractUsageFromJson(value: unknown): Partial<StreamUsage> {
  if (!value || typeof value !== 'object') return {};
  const { usage } = value as Record<string, unknown>;
  if (!usage || typeof usage !== 'object') return {};
  const { promptTokens, completionTokens, costUsd } = usage as Record<string, unknown>;
  return {
    ...(typeof promptTokens === 'number' && typeof completionTokens === 'number'
      ? { promptTokens, completionTokens }
      : {}),
    // It counts against budgets, so nothing below zero may take spend away again.
    ...(typeof costUsd === 'number' && Number.isFinite(costUsd) && costUsd >= 0 ? { costUsd } : {}),
  };
}

export function parseRuntimeResponse(
  raw: string,
  promptText: string,
): { text: string; usage: StreamUsage } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error('[external-runtime] runtime returned no assistant text');
  }

  try {
    const parsed = JSON.parse(trimmed);
    const text = extractTextFromJson(parsed);
    if (!text) {
      throw new Error('[external-runtime] runtime response JSON did not contain assistant text');
    }
    return {
      text,
      usage: {
        promptTokens: estimateTokens(promptText),
        completionTokens: estimateTokens(text),
        ...extractUsageFromJson(parsed),
      },
    };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('[external-runtime]')) {
      throw error;
    }
    return {
      text: trimmed,
      usage: {
        promptTokens: estimateTokens(promptText),
        completionTokens: estimateTokens(trimmed),
      },
    };
  }
}
