/** Turns the untyped records of a Paperclip export into the fields Team-X uses. */

import type {
  RuntimeProfileKind,
  RuntimeProfileSecretRef,
  TicketPriority,
  TicketStatus,
} from '@team-x/shared-types';

import { isRecord } from './paperclip-export-folder.js';

interface AgentRecord {
  id: string;
  name: string;
  title: string;
  roleId: string;
  level: string;
  managerId: string | null;
  providerPref: string | undefined;
  modelPref: string | undefined;
  skillIds: string[];
}

export interface AdapterRecord {
  id: string;
  name: string;
  type: string;
  providerId: string;
  config: Record<string, unknown>;
  boundAgentIds: string[];
}

interface WorkRecord {
  id: string;
  kind: 'task' | 'issue';
  title: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  assigneeId: string | null;
  labels: string[];
  dependencies: string[];
  createdAt: number;
  updatedAt: number;
}

interface SkillRecord {
  id: string;
  name: string;
  sourceRef: string;
  assignedAgentIds: string[];
}

const SECRET_REF_VERSION = 'runtime-secret-ref-v1';

const SUPPORTED_ADAPTER_KIND_BY_TYPE: Array<[RegExp, RuntimeProfileKind]> = [
  [/^(teamx|internal|teamx-internal)$/i, 'teamx-internal'],
  [/^(bash|shell|cli|command)$/i, 'bash'],
  [/^(http|webhook|hosted|hosted-bot|api)$/i, 'http'],
  [/^codex$/i, 'codex'],
  [/^(claude|claude-code)$/i, 'claude-code'],
  [/^cursor$/i, 'cursor'],
];

export function readString(record: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

function readStringArray(record: Record<string, unknown>, keys: string[]): string[] {
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) {
      return value
        .map((entry) =>
          typeof entry === 'string' || typeof entry === 'number' ? String(entry) : '',
        )
        .map((entry) => entry.trim())
        .filter(Boolean);
    }
  }
  return [];
}

function readRecord(record: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  for (const key of keys) {
    const value = record[key];
    if (isRecord(value)) return value;
  }
  return {};
}

export function slugify(value: string, fallback: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
  return normalized || fallback;
}

export function uniqueId(prefix: string, raw: string, used: Set<string>): string {
  const base = `${prefix}-${slugify(raw, 'item')}`.slice(0, 72);
  let candidate = base;
  let index = 2;
  while (used.has(candidate)) {
    candidate = `${base}-${index}`;
    index += 1;
  }
  used.add(candidate);
  return candidate;
}

function normalizeTimestamp(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function normalizeTicketStatus(value: string): TicketStatus {
  const normalized = value.trim().toLowerCase();
  if (['in_progress', 'in-progress', 'working', 'doing', 'active'].includes(normalized)) {
    return 'in-progress';
  }
  if (['blocked', 'waiting', 'paused'].includes(normalized)) return 'blocked';
  if (['done', 'closed', 'complete', 'completed', 'resolved'].includes(normalized)) return 'done';
  return 'open';
}

function normalizeTicketPriority(value: string): TicketPriority {
  const normalized = value.trim().toLowerCase();
  if (['critical', 'urgent', 'p0'].includes(normalized)) return 'critical';
  if (['high', 'p1'].includes(normalized)) return 'high';
  if (['low', 'p3', 'backlog'].includes(normalized)) return 'low';
  return 'medium';
}

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return (
    normalized === 'apikey' ||
    normalized === 'token' ||
    normalized === 'secret' ||
    normalized === 'password' ||
    normalized.endsWith('apikey') ||
    normalized.endsWith('token') ||
    normalized.endsWith('secret') ||
    normalized.endsWith('password')
  );
}

function secretRef(providerId: string): RuntimeProfileSecretRef {
  return {
    type: 'secret_ref',
    providerId,
    key: 'apiKey',
    version: SECRET_REF_VERSION,
  };
}

export function sanitizeAdapterValue(value: unknown, providerId: string): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeAdapterValue(entry, providerId));
  }
  if (!isRecord(value)) return value;

  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (isSensitiveKey(key)) {
      next[key] = secretRef(providerId);
      continue;
    }
    next[key] = sanitizeAdapterValue(child, providerId);
  }
  return next;
}

export function adapterKind(type: string): RuntimeProfileKind | null {
  for (const [pattern, kind] of SUPPORTED_ADAPTER_KIND_BY_TYPE) {
    if (pattern.test(type)) return kind;
  }
  return null;
}

export function normalizeAgents(
  rawAgents: unknown[],
  usedIds: Set<string>,
): {
  agents: AgentRecord[];
  idMap: Map<string, string>;
} {
  const idMap = new Map<string, string>();
  const agents = rawAgents.filter(isRecord).map((record, index) => {
    const originalId = readString(record, ['id', 'agentId', 'slug'], `agent-${index + 1}`);
    const name = readString(record, ['name', 'displayName'], `Paperclip Agent ${index + 1}`);
    const id = uniqueId('pc-agent', originalId || name, usedIds);
    idMap.set(originalId, id);
    return {
      id,
      name,
      title: readString(record, ['title', 'role', 'jobTitle'], 'Paperclip Agent'),
      roleId: slugify(readString(record, ['roleId', 'role', 'title'], 'operator'), 'operator'),
      level: readString(record, ['level'], 'ic'),
      managerId: readString(record, ['managerId', 'manager_id'], '') || null,
      providerPref: readString(record, ['provider', 'providerPref'], '') || undefined,
      modelPref: readString(record, ['model', 'modelPref'], '') || undefined,
      skillIds: readStringArray(record, ['skillIds', 'skills']),
    } satisfies AgentRecord;
  });
  return { agents, idMap };
}

export function normalizeAdapters(rawAdapters: unknown[]): AdapterRecord[] {
  return rawAdapters.filter(isRecord).map((record, index) => {
    const id = readString(record, ['id', 'adapterId', 'slug'], `adapter-${index + 1}`);
    const name = readString(record, ['name', 'displayName'], `Paperclip Adapter ${index + 1}`);
    const type = readString(record, ['type', 'kind', 'adapterKind'], 'unknown');
    const providerId = slugify(
      readString(record, ['providerId', 'provider', 'runtimeProvider'], type),
      'paperclip',
    );
    return {
      id,
      name,
      type,
      providerId,
      config: readRecord(record, ['config', 'settings', 'adapterConfig']),
      boundAgentIds: readStringArray(record, ['agentIds', 'boundAgentIds', 'assignedAgentIds']),
    };
  });
}

export function normalizeWork(
  rawItems: unknown[],
  kind: WorkRecord['kind'],
  now: number,
): WorkRecord[] {
  return rawItems.filter(isRecord).map((record, index) => {
    const id = readString(record, ['id', 'taskId', 'issueId', 'slug'], `${kind}-${index + 1}`);
    return {
      id,
      kind,
      title: readString(record, ['title', 'name', 'summary'], `${kind} ${index + 1}`),
      description: readString(record, ['description', 'body', 'details'], ''),
      status: normalizeTicketStatus(readString(record, ['status', 'state'], 'open')),
      priority: normalizeTicketPriority(readString(record, ['priority', 'severity'], 'medium')),
      assigneeId: readString(record, ['assigneeId', 'agentId', 'ownerId'], '') || null,
      labels: Array.from(
        new Set(['paperclip', kind, ...readStringArray(record, ['labels', 'tags'])]),
      ).sort(),
      dependencies: readStringArray(record, ['dependencies', 'dependencyIds', 'blockedBy']),
      createdAt: normalizeTimestamp(record.createdAt, now),
      updatedAt: normalizeTimestamp(record.updatedAt, now),
    };
  });
}

export function normalizeSkills(rawSkills: unknown[]): SkillRecord[] {
  return rawSkills.filter(isRecord).map((record, index) => {
    const id = readString(record, ['id', 'skillId', 'slug'], `skill-${index + 1}`);
    return {
      id,
      name: readString(record, ['name', 'displayName'], `Paperclip Skill ${index + 1}`),
      sourceRef: readString(record, ['sourceRef', 'path', 'repo', 'url'], `paperclip:${id}`),
      assignedAgentIds: readStringArray(record, ['agentIds', 'assignedAgentIds']),
    };
  });
}
