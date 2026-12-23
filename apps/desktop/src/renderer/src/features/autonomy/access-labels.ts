import type {
  CloudWorkspaceLinkState,
  CompanySharingReadiness,
  OperatorAuthMode,
  OperatorInviteStatus,
  OperatorMembership,
  OperatorMembershipRole,
} from '@team-x/shared-types';

import type { LampTone } from '@/components/console/index.js';
import { NONE, humanize } from '@/lib/format.js';

interface State {
  label: string;
  tone: LampTone;
}

export const AUTH_MODE_LABELS: Record<OperatorAuthMode, string> = {
  local: 'This device',
  invited: 'Invited',
  cloud: 'Cloud',
};

/** Matches what each role is granted when an invite is accepted. */
export const ROLE_DESCRIPTIONS: Record<OperatorMembershipRole, string> = {
  owner: 'Approves and manages everything.',
  admin: 'Approves budgets and authority, and manages routines and runtimes.',
  operator: 'Supervises work. Approves and manages nothing.',
  reviewer: 'Reads and comments. Approves and manages nothing.',
};

export const INVITE_STATES: Record<OperatorInviteStatus, State> = {
  pending: { label: 'Waiting', tone: 'hold' },
  accepted: { label: 'Accepted', tone: 'go' },
  revoked: { label: 'Revoked', tone: 'off' },
  expired: { label: 'Expired', tone: 'off' },
};

export const READINESS_STATES: Record<CompanySharingReadiness, State> = {
  ready: { label: 'Ready', tone: 'go' },
  warning: { label: 'Not ready', tone: 'hold' },
  blocked: { label: 'Blocked', tone: 'hold' },
};

/**
 * `linked` stays unlit: ids are reserved on this device, but no hosted service
 * exists to link to yet (FEATURE_MATURITY.cloudWorkspaceLink).
 */
export const LINK_STATES: Record<CloudWorkspaceLinkState, State> = {
  unlinked: { label: 'Not linked', tone: 'off' },
  linking: { label: 'Linking', tone: 'live' },
  linked: { label: 'Ids reserved', tone: 'off' },
  'sync-paused': { label: 'Sync paused', tone: 'hold' },
  'sync-degraded': { label: 'Sync failing', tone: 'fault' },
  unlinking: { label: 'Unlinking', tone: 'live' },
};

const listed = (entries: readonly (string | false)[]) =>
  humanize(entries.filter((entry) => entry !== false).join(', ')) || NONE;

export function approves({ canApproveBudget, canApproveAuthority }: OperatorMembership): string {
  return listed([canApproveBudget && 'budgets', canApproveAuthority && 'authority']);
}

export function manages({ canManageRoutines, canManageRuntimes }: OperatorMembership): string {
  return listed([canManageRoutines && 'routines', canManageRuntimes && 'runtimes']);
}
