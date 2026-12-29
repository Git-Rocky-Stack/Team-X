/**
 * Lets an employee think with an external runtime (a command on this computer or
 * an HTTP service) in the place where others use a model provider.
 */

import { spawn } from 'node:child_process';

import type { ProviderStreamFn } from '@team-x/provider-router';
import type { RuntimeProfile } from '@team-x/shared-types';

import type { EmployeeRow } from '../db/repos/employees.js';
import type { TicketCheckoutsRepo } from '../db/repos/ticket-checkouts.js';

import { cutText } from './context-blocks.js';
import { createLocalNetworkFetch } from './local-gguf/local-network-fetch.js';
import type { RuntimeAuditNormalizer } from './runtime-audit-normalizer-service.js';
import { type SpawnLike, runRuntimeCommand } from './runtime-command.js';
import {
  type RuntimeBudgetAdmissionGate,
  type RuntimeLifecycleDeps,
  startRuntimeLifecycle,
} from './runtime-lifecycle.js';
import {
  type RuntimeInvocationPayload,
  buildInvocationPayload,
  parseRuntimeResponse,
} from './runtime-protocol.js';
import { type RuntimeSecretReader, resolveRuntimeEnvironment } from './runtime-secret-refs.js';
import type { RuntimeSessionService } from './runtime-session-service.js';
import {
  type RuntimeWorkspacePaths,
  ensureRuntimeWorkspacePaths,
} from './runtime-workspace-service.js';

type FetchLike = typeof fetch;

export interface ExternalRuntimeResolvedProvider {
  providerName: string;
  providerKind: string;
  model: string;
  stream: ProviderStreamFn;
}

/**
 * Throws when Settings → Privacy forbids the runtime at this moment.
 *
 * `localOnly` says that it forbids cloud, so an HTTP runtime may only reach the
 * local network. Its request then goes through the local-network fetch,
 * which checks the address each socket connects to (no DNS rebinding,
 * no proxy, no redirects).
 */
export type PrivacyCheck = () => Promise<{ localOnly: boolean }>;

export interface ExternalRuntimeAdapters {
  createResolvedProvider(input: {
    employee: EmployeeRow;
    profile: RuntimeProfile;
    /** Asked right before the work goes out. Absent: nothing is forbidden. */
    checkPrivacy?: PrivacyCheck;
  }): ExternalRuntimeResolvedProvider | null;
}

export interface ExternalRuntimeAdaptersDeps {
  fetchFn?: FetchLike;
  /** Fetch for local-only HTTP runtimes; defaults to createLocalNetworkFetch(). */
  localNetworkFetchFn?: FetchLike;
  spawnFn?: SpawnLike;
  secretsStore?: RuntimeSecretReader;
  userDataDir?: string;
  ensureWorkspaceFn?: typeof ensureRuntimeWorkspacePaths;
  runtimeSessionService?: RuntimeSessionService;
  ticketCheckoutsRepo?: TicketCheckoutsRepo;
  runtimeAuditNormalizer?: RuntimeAuditNormalizer;
  budgetAdmissionGate?: RuntimeBudgetAdmissionGate;
  checkoutLeaseMs?: number;
  now?: () => number;
}

const DEFAULT_CHECKOUT_LEASE_MS = 5 * 60 * 1000;

interface RuntimeRequest {
  payload: RuntimeInvocationPayload;
  workspace: RuntimeWorkspacePaths | null;
  signal: AbortSignal | undefined;
}

/** How a request reaches a runtime. */
interface RuntimeTransport {
  kind: 'command' | 'http';
  endpointUrl?: string;
  /** What the session shows while the runtime works. */
  progress: string;
  /** Resolves with the raw answer. */
  ask(request: RuntimeRequest): Promise<string>;
}

function getOptionalString(
  config: Record<string, unknown> | null | undefined,
  key: string,
): string | null {
  const value = config?.[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function workspaceEnvironment(workspace: RuntimeWorkspacePaths): Record<string, string> {
  return {
    TEAM_X_RUNTIME_ROOT: workspace.root,
    TEAM_X_RUNTIME_HOME: workspace.home,
    TEAM_X_RUNTIME_WORKSPACE: workspace.workspace,
    TEAM_X_RUNTIME_LOGS: workspace.logs,
    TEAM_X_RUNTIME_TMP: workspace.tmp,
  };
}

function commandTransport(args: {
  command: string;
  config: RuntimeProfile['config'];
  secrets: RuntimeSecretReader | undefined;
  spawnFn: SpawnLike;
  checkPrivacy: PrivacyCheck;
}): RuntimeTransport {
  const { command, config, secrets, spawnFn, checkPrivacy } = args;
  return {
    kind: 'command',
    progress: 'Launching command runtime.',
    async ask({ payload, workspace, signal }) {
      const env = await resolveRuntimeEnvironment({ config, secrets });
      await checkPrivacy();
      return runRuntimeCommand({
        command,
        workingDirectory:
          getOptionalString(config, 'workingDirectory') ?? workspace?.workspace ?? null,
        env: { ...env, ...(workspace ? workspaceEnvironment(workspace) : {}) },
        request: JSON.stringify(payload),
        signal,
        spawnFn,
      });
    },
  };
}

const MAX_ERROR_CHARS = 300;

function httpTransport(endpointUrl: string, pickFetch: () => Promise<FetchLike>): RuntimeTransport {
  return {
    kind: 'http',
    endpointUrl,
    progress: 'Posting HTTP runtime request.',
    async ask({ payload, signal }) {
      const fetchFn = await pickFetch();
      const response = await fetchFn(endpointUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-team-x-runtime': payload.version },
        body: JSON.stringify(payload),
        signal,
      });
      const body = await response.text();
      if (response.ok) return body;
      // Shown in the run, the chat and the log, and it can repeat what was sent.
      const reason = body.trim() || `[external-runtime] HTTP adapter returned ${response.status}`;
      const isLong = reason.length > MAX_ERROR_CHARS;
      throw new Error(isLong ? `${cutText(reason, MAX_ERROR_CHARS)}...` : reason);
    },
  };
}

function createRuntimeStream(args: {
  transport: RuntimeTransport;
  employee: EmployeeRow;
  profile: RuntimeProfile;
  prepareWorkspace(): Promise<RuntimeWorkspacePaths | null>;
  lifecycleDeps: RuntimeLifecycleDeps;
}): ProviderStreamFn {
  const { transport, employee, profile, prepareWorkspace, lifecycleDeps } = args;
  return async function* (input) {
    const workspace = await prepareWorkspace();
    const payload = buildInvocationPayload({
      employee,
      profile,
      system: input.system,
      messages: input.messages,
      maxSteps: input.maxSteps ?? 1,
      tools: input.tools,
      workspace,
    });
    const lifecycle = startRuntimeLifecycle({
      deps: lifecycleDeps,
      employee,
      profile,
      transport: transport.kind,
      endpointUrl: transport.endpointUrl,
      workspace,
      runId: input.runId,
      threadId: input.threadId,
      currentTicketId: input.currentTicketId,
    });
    try {
      await lifecycle?.heartbeat({ message: 'Runtime execution started.' });
      await lifecycle?.heartbeat({ message: transport.progress });
      const answer = await transport.ask({ payload, workspace, signal: input.signal });
      const { text, usage } = parseRuntimeResponse(answer, payload.prompt);
      await lifecycle?.heartbeat({ message: 'Runtime response parsed.', usage });
      lifecycle?.recordOutput({ text, usage });
      yield { delta: text };
      yield { done: true, usage };
      await lifecycle?.complete({ usage });
    } catch (error) {
      lifecycle?.fail({ error, signal: input.signal });
      throw error;
    }
  };
}

export function createExternalRuntimeAdapters(
  deps: ExternalRuntimeAdaptersDeps = {},
): ExternalRuntimeAdapters {
  const {
    userDataDir,
    fetchFn = fetch,
    localNetworkFetchFn = createLocalNetworkFetch(),
    spawnFn = spawn,
    ensureWorkspaceFn = ensureRuntimeWorkspacePaths,
  } = deps;
  const lifecycleDeps: RuntimeLifecycleDeps = {
    runtimeSessionService: deps.runtimeSessionService,
    ticketCheckoutsRepo: deps.ticketCheckoutsRepo,
    runtimeAuditNormalizer: deps.runtimeAuditNormalizer,
    budgetAdmissionGate: deps.budgetAdmissionGate,
    checkoutLeaseMs: deps.checkoutLeaseMs ?? DEFAULT_CHECKOUT_LEASE_MS,
    now: deps.now ?? Date.now,
  };

  /** Null when the profile does not say how to reach its runtime. */
  function selectTransport(
    { kind, config }: RuntimeProfile,
    checkPrivacy: PrivacyCheck,
  ): RuntimeTransport | null {
    const command = getOptionalString(config, 'command');
    const byCommand = () =>
      command
        ? commandTransport({ command, config, secrets: deps.secretsStore, spawnFn, checkPrivacy })
        : null;
    const byUrl = (key: 'baseUrl' | 'endpointUrl') => {
      const url = getOptionalString(config, key);
      const pickFetch = async () => {
        const { localOnly } = await checkPrivacy();
        return localOnly ? localNetworkFetchFn : fetchFn;
      };
      return url ? httpTransport(url, pickFetch) : null;
    };
    switch (kind) {
      case 'bash':
        return byCommand();
      case 'http':
        return byUrl('baseUrl');
      case 'codex':
      case 'claude-code':
      case 'cursor':
        return byCommand() ?? byUrl('endpointUrl');
      default:
        return null;
    }
  }

  return {
    createResolvedProvider({
      employee,
      profile,
      checkPrivacy = async () => ({ localOnly: false }),
    }) {
      const transport = profile.enabled ? selectTransport(profile, checkPrivacy) : null;
      if (!transport) return null;
      return {
        providerName: `runtime:${profile.kind}`,
        providerKind: profile.kind,
        model: profile.slug,
        stream: createRuntimeStream({
          transport,
          employee,
          profile,
          lifecycleDeps,
          prepareWorkspace: async () =>
            userDataDir === undefined
              ? null
              : ensureWorkspaceFn({
                  userDataDir,
                  companySlug: employee.companyId,
                  employeeId: employee.id,
                  runtimeKind: profile.kind,
                  runtimeProfileSlug: profile.slug,
                }),
        }),
      };
    },
  };
}
