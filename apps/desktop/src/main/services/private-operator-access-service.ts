import type {
  OperatorAccessEntry,
  PrivateOperatorAccessAction,
  PrivateOperatorAccessActionDecision,
  PrivateOperatorAccessMode,
  PrivateOperatorAccessPlan,
  PrivateOperatorAccessRequest,
  PrivateOperatorAccessStatus,
  PrivateOperatorMissionControlSnapshot,
} from '@team-x/shared-types';
import { PRIVATE_OPERATOR_ACCESS_MODES } from '@team-x/shared-types';

import type { OperatorAccessService } from './operator-access-service.js';
import type { RuntimeOperationsService } from './runtime-operations-service.js';

// The data contract moved to `@team-x/shared-types/private-operator.ts` when
// this service was wired to IPC: the renderer renders the plan, so both sides
// of the boundary need the same shapes. Re-exported here so the service stays
// the single import site for anything in the main process that consumes it.
export type {
  PrivateOperatorAccessAction,
  PrivateOperatorAccessActionDecision,
  PrivateOperatorAccessMode,
  PrivateOperatorAccessPlan,
  PrivateOperatorAccessRequest,
  PrivateOperatorAccessStatus,
  PrivateOperatorMissionControlSnapshot,
};
export {
  PRIVATE_OPERATOR_ACCESS_ACTIONS,
  PRIVATE_OPERATOR_ACCESS_MODES,
} from '@team-x/shared-types';

export interface PrivateOperatorAccessServiceDeps {
  operatorAccessService: Pick<
    OperatorAccessService,
    'getSharingReadiness' | 'listByCompany' | 'listInvitesByCompany'
  >;
  runtimeOperationsService: Pick<RuntimeOperationsService, 'snapshot'>;
  now?: () => number;
}

const DEFAULT_BIND_HOST = '127.0.0.1';
const DEFAULT_PORT = 48731;
/** What each read-only action shows on the other device. */
const READ_ACTIONS: ReadonlyArray<[PrivateOperatorAccessAction, string]> = [
  ['mission-control.read', 'Who is working and what needs attention.'],
  ['runtime.read', 'Which runtimes are running and whether they respond.'],
  ['tickets.read', 'Tickets and their discussions.'],
  ['artifacts.read', 'What employees have delivered.'],
];
const LOCALHOST_ALIASES = new Set(['127.0.0.1', 'localhost', '::1']);

function normalizeMode(
  mode: PrivateOperatorAccessMode | null | undefined,
): PrivateOperatorAccessMode {
  return mode && PRIVATE_OPERATOR_ACCESS_MODES.includes(mode) ? mode : 'localhost';
}

function normalizePort(port: number | null | undefined): number {
  if (!Number.isInteger(port)) return DEFAULT_PORT;
  return port as number;
}

function pushAction(
  decisions: PrivateOperatorAccessActionDecision[],
  action: PrivateOperatorAccessAction,
  allowed: boolean,
  reason: string,
): void {
  decisions.push({ action, allowed, reason });
}

function selectOperator(
  entries: readonly OperatorAccessEntry[],
  operatorId: string | null | undefined,
): OperatorAccessEntry | null {
  if (operatorId) {
    return entries.find((entry) => entry.operator.id === operatorId) ?? null;
  }
  return (
    entries.find((entry) => entry.membership.role === 'owner') ??
    entries.find((entry) => entry.membership.role === 'admin') ??
    entries[0] ??
    null
  );
}

function guidanceForMode(mode: PrivateOperatorAccessMode): string[] {
  if (mode === 'tailscale') {
    return [
      'Leave Team-X on this machine and share it with your own devices through your tailnet.',
      'Decide in Tailscale which devices may connect. It also keeps the record of who did.',
      'Start with reading. Allow approvals once that works.',
    ];
  }
  if (mode === 'hosted-bridge') {
    return [
      'Use the bridge for reading only until sync and sign-in are proven.',
      'Send status out. Do not take in requests to start work or change secrets.',
      'Accept an approval only from someone who is a member of this workspace.',
    ];
  }
  return [
    'Nothing outside this machine can connect.',
    'To use a phone, choose a private tunnel such as Tailscale.',
    'Allow reading first, then approvals, then starting work.',
  ];
}

function guardrailsForMode(mode: PrivateOperatorAccessMode): string[] {
  const common = [
    'Team-X listens on this machine only, never on 0.0.0.0 or a network address.',
    'Secrets are never sent, logged or put in a link.',
    'Remote access is for watching over work, not for running it unattended.',
  ];
  if (mode === 'hosted-bridge') {
    return [
      ...common,
      'The bridge may ask for a review. Starting work and changing secrets stay on this machine.',
    ];
  }
  return common;
}

export function createPrivateOperatorAccessService({
  operatorAccessService,
  runtimeOperationsService,
  now = Date.now,
}: PrivateOperatorAccessServiceDeps) {
  function plan(input: PrivateOperatorAccessRequest): PrivateOperatorAccessPlan {
    const generatedAt = now();
    const mode = normalizeMode(input.mode);
    const bindHost = input.bindHost?.trim() || DEFAULT_BIND_HOST;
    const port = normalizePort(input.port);
    const warnings: string[] = [];
    const actions: PrivateOperatorAccessActionDecision[] = [];
    const operators = operatorAccessService.listByCompany(input.companyId);
    const selected = selectOperator(operators, input.operatorId);

    if (!selected) {
      warnings.push('Nobody is a member of this workspace yet.');
    } else if (input.operatorId && selected.operator.id !== input.operatorId) {
      warnings.push('The chosen operator is not a member of this workspace.');
    }

    if (!LOCALHOST_ALIASES.has(bindHost.toLowerCase())) {
      warnings.push(
        `Team-X will not listen on ${bindHost}. Use 127.0.0.1 and put a private tunnel in front of it.`,
      );
    }

    if (port < 1024 || port > 65_535) {
      warnings.push(`Port ${port} cannot be used. Choose one from 1024 to 65535.`);
    }

    const blocked = warnings.length > 0;
    const role = selected?.membership.role ?? null;
    const canApprove =
      Boolean(selected?.membership.canApproveAuthority) ||
      Boolean(selected?.membership.canApproveBudget);
    const canManageRuntimes = Boolean(selected?.membership.canManageRuntimes);
    const isPrivileged = role === 'owner' || role === 'admin';

    for (const [action, shows] of READ_ACTIONS) {
      pushAction(actions, action, !blocked, blocked ? 'Resolve the warnings above first.' : shows);
    }

    pushAction(
      actions,
      'approvals.review',
      !blocked && Boolean(input.allowApprovalActions) && canApprove,
      !input.allowApprovalActions
        ? 'Off until you allow it. Reading comes first.'
        : canApprove
          ? 'Your role may approve spending or permissions.'
          : 'Your role may not approve spending or permissions.',
    );

    pushAction(
      actions,
      'runtime.launch',
      !blocked && Boolean(input.allowRuntimeActions) && canManageRuntimes,
      !input.allowRuntimeActions
        ? 'Off until you allow it. Work can then be started from the other device.'
        : canManageRuntimes
          ? 'Your role may start and stop runtimes.'
          : 'Your role may not manage runtimes.',
    );

    pushAction(
      actions,
      'secrets.write',
      !blocked &&
        Boolean(input.allowSecretChanges) &&
        canManageRuntimes &&
        isPrivileged &&
        mode === 'localhost',
      !input.allowSecretChanges
        ? 'Off until you allow it, and only ever on this machine.'
        : mode !== 'localhost'
          ? 'Secrets can only be changed on this machine.'
          : canManageRuntimes && isPrivileged
            ? 'Your role may change secrets on this machine.'
            : 'Only an owner or admin who manages runtimes may change secrets.',
    );

    const allowedActions = actions.filter((action) => action.allowed);
    const blockedActions = actions.filter((action) => !action.allowed);
    const readOnlyAllowed = allowedActions.some(
      (action) => action.action === 'mission-control.read',
    );
    const status: PrivateOperatorAccessStatus = blocked
      ? 'blocked'
      : blockedActions.length > 0 && readOnlyAllowed
        ? 'warning'
        : 'ready';

    return {
      companyId: input.companyId,
      generatedAt,
      mode,
      status,
      bindHost: DEFAULT_BIND_HOST,
      port,
      operatorId: selected?.operator.id ?? null,
      operatorRole: role,
      exposure: 'localhost-only',
      guidance: guidanceForMode(mode),
      warnings,
      guardrails: guardrailsForMode(mode),
      allowedActions,
      blockedActions,
    };
  }

  return {
    plan,

    snapshot(input: PrivateOperatorAccessRequest): PrivateOperatorMissionControlSnapshot {
      const access = plan(input);
      const operators = operatorAccessService.listByCompany(input.companyId);
      const pendingInvites = operatorAccessService
        .listInvitesByCompany(input.companyId)
        .filter((invite) => invite.status === 'pending');
      return {
        companyId: input.companyId,
        generatedAt: access.generatedAt,
        access,
        sharingReadiness: operatorAccessService.getSharingReadiness(input.companyId),
        operators,
        pendingInvites,
        runtimeOperations: access.allowedActions.some(
          (action) => action.action === 'mission-control.read',
        )
          ? runtimeOperationsService.snapshot(input.companyId)
          : null,
      };
    },
  };
}

export type PrivateOperatorAccessService = ReturnType<typeof createPrivateOperatorAccessService>;
