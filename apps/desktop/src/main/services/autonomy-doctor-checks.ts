/**
 * The checks behind Autonomy, Doctor. Each one looks at one part of the app and
 * returns what a person should act on; nothing to report is an empty list.
 */

import type {
  AutonomyDoctorCheckId,
  AutonomyDoctorFinding,
  AutonomyDoctorFindingSeverity,
  BudgetOverview,
  ProviderConfig,
  RuntimeOperationsSnapshot,
  RuntimeProfileSummary,
} from '@team-x/shared-types';

import type { BackupEntry } from './backup.js';
import {
  type RuntimeSecretReader,
  collectRuntimeSecretRefs,
  isRuntimeSecretRef,
} from './runtime-secret-refs.js';

interface DbDiagnostics {
  quickCheck(): string;
  hasTable(tableName: string): boolean;
}

interface McpServerHealthRow {
  id: string;
  name: string;
  enabled: boolean;
  lastHealth: string | null;
}

export interface AutonomyDoctorServiceDeps {
  dbDiagnostics: DbDiagnostics;
  backupService: {
    list(): Promise<BackupEntry[]>;
  };
  runtimeProfilesService: {
    list(companyId: string): RuntimeProfileSummary[];
  };
  runtimeOperationsService: {
    snapshot(companyId: string): RuntimeOperationsSnapshot;
  };
  mcpServersRepo: {
    listByCompany(companyId: string): McpServerHealthRow[];
  };
  providersService: {
    list(): ProviderConfig[];
    isConfigured(providerId: string): Promise<boolean>;
  };
  budgetGovernanceService: {
    getOverview(companyId: string): BudgetOverview;
  };
  secretsStore: RuntimeSecretReader;
  pathExists?: (path: string) => boolean;
  now?: () => number;
}

/** What one run looks at. `now` is the same for every check. */
export interface DoctorContext {
  deps: AutonomyDoctorServiceDeps;
  companyId: string;
  now: number;
  pathExists: (path: string) => boolean;
  profiles: RuntimeProfileSummary[];
  snapshot: RuntimeOperationsSnapshot;
}

type DoctorCheck = (
  ctx: DoctorContext,
) => AutonomyDoctorFinding[] | Promise<AutonomyDoctorFinding[]>;

const REQUIRED_RUNTIME_TABLES = [
  'companies',
  'employees',
  'runtime_profiles',
  'employee_runtime_bindings',
  'runtime_sessions',
  'runtime_heartbeats',
  'ticket_checkouts',
  'budget_policies',
  'budget_ledger_entries',
  'approval_items',
  'artifacts',
  'mcp_servers',
  'providers',
] as const;

const SENSITIVE_KEY_PATTERN = /(?:api[_-]?key|token|secret|password)$/i;
const BACKUP_WARNING_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const BACKUP_BLOCKED_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function makeFinding(input: {
  id: string;
  severity: AutonomyDoctorFindingSeverity;
  title: string;
  detail: string;
  action?: string | null;
  refs?: string[];
}): AutonomyDoctorFinding {
  return {
    id: input.id,
    severity: input.severity,
    title: input.title,
    detail: input.detail,
    action: input.action ?? null,
    refs: input.refs ?? [],
  };
}

function isSensitiveInlineValue(key: string, value: unknown): boolean {
  if (!SENSITIVE_KEY_PATTERN.test(key)) return false;
  if (isRuntimeSecretRef(value)) return false;
  if (typeof value !== 'string') return value !== null && value !== undefined;
  return value.trim().length > 0;
}

function collectInlineSensitiveValues(
  value: unknown,
  path = 'config',
): Array<{ path: string; key: string }> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const refs: Array<{ path: string; key: string }> = [];
  for (const [key, child] of Object.entries(value)) {
    const childPath = `${path}.${key}`;
    if (isSensitiveInlineValue(key, child)) {
      refs.push({ path: childPath, key });
      continue;
    }
    refs.push(...collectInlineSensitiveValues(child, childPath));
  }
  return refs;
}

function profileIsExecutionCapable(profile: RuntimeProfileSummary): boolean {
  return profile.enabled && profile.executionMode === 'native';
}

function backupAgeMs(entry: BackupEntry, now: number): number | null {
  const parsed = Date.parse(entry.createdAt);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, now - parsed);
}

/** `1 budget`, `3 budgets`. */
function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

function daysText(ms: number): string {
  return count(Math.floor(ms / (24 * 60 * 60 * 1000)), 'day');
}

function checkDbIntegrity(ctx: DoctorContext): AutonomyDoctorFinding[] {
  const result = ctx.deps.dbDiagnostics.quickCheck().trim();
  if (result.toLowerCase() === 'ok') {
    return [];
  }

  return [
    makeFinding({
      id: 'db-integrity.quick-check',
      severity: 'blocked',
      title: 'The database file is damaged',
      detail: result,
      action: 'Restore the latest backup in Settings, Data before you start more work.',
    }),
  ];
}

function checkMigrations(ctx: DoctorContext): AutonomyDoctorFinding[] {
  const missing = REQUIRED_RUNTIME_TABLES.filter(
    (table) => !ctx.deps.dbDiagnostics.hasTable(table),
  );
  if (missing.length === 0) {
    return [];
  }

  return missing.map((table) =>
    makeFinding({
      id: `migrations.${table}`,
      severity: 'blocked',
      title: `The ${table} table is missing`,
      detail: 'Runtimes cannot work without it.',
      action: 'Restart Team-X. It updates the database when it starts.',
    }),
  );
}

async function checkBackupPosture(ctx: DoctorContext): Promise<AutonomyDoctorFinding[]> {
  const backups = await ctx.deps.backupService.list();
  if (backups.length === 0) {
    return [
      makeFinding({
        id: 'backup-posture.none',
        severity: 'warning',
        title: 'No backup exists',
        detail: 'Without one, there is no way back from a mistake an agent makes on its own.',
        action: 'Create a backup in Settings, Data.',
      }),
    ];
  }

  const [latest] = backups;
  const age = latest ? backupAgeMs(latest, ctx.now) : null;
  const findings: AutonomyDoctorFinding[] = [];
  if (latest && latest.manifest === null) {
    findings.push(
      makeFinding({
        id: 'backup-posture.manifest',
        severity: 'warning',
        title: 'The latest backup is incomplete',
        detail: `${latest.filename} does not list what it holds, so it may not restore.`,
        action: 'Create a new backup in Settings, Data.',
        refs: [latest.path],
      }),
    );
  }
  if (age !== null && age >= BACKUP_BLOCKED_AGE_MS) {
    findings.push(
      makeFinding({
        id: 'backup-posture.age.blocked',
        severity: 'blocked',
        title: 'The latest backup is out of date',
        detail: `It is ${daysText(age)} old.`,
        action: 'Create a new backup in Settings, Data.',
        refs: latest ? [latest.path] : [],
      }),
    );
  } else if (age !== null && age >= BACKUP_WARNING_AGE_MS) {
    findings.push(
      makeFinding({
        id: 'backup-posture.age.warning',
        severity: 'warning',
        title: 'The latest backup is getting old',
        detail: `It is ${daysText(age)} old.`,
        action: 'Create a new backup in Settings, Data.',
        refs: latest ? [latest.path] : [],
      }),
    );
  }

  return findings;
}

function checkRuntimeProfiles(ctx: DoctorContext): AutonomyDoctorFinding[] {
  const findings: AutonomyDoctorFinding[] = [];
  const nativeProfiles = ctx.profiles.filter(profileIsExecutionCapable);

  if (ctx.profiles.length === 0) {
    findings.push(
      makeFinding({
        id: 'runtime-profiles.none',
        severity: 'warning',
        title: 'There are no runtimes',
        detail: 'A runtime says where an employee’s work is carried out.',
        action: 'Create one in Autonomy, Runtimes and assign it to employees.',
      }),
    );
  } else if (nativeProfiles.length === 0) {
    findings.push(
      makeFinding({
        id: 'runtime-profiles.no-native',
        severity: 'warning',
        title: 'All work runs inside Team-X',
        detail: 'No command line, HTTP or coding agent runtime is turned on.',
        action: 'Turn one on in Autonomy, Runtimes if employees should work outside Team-X.',
      }),
    );
  }

  for (const profile of ctx.profiles) {
    if (profile.enabled && profile.boundEmployeeCount === 0) {
      findings.push(
        makeFinding({
          id: `runtime-profiles.${profile.id}.unbound`,
          severity: 'warning',
          title: `Nobody uses ${profile.name}`,
          detail: 'This runtime is turned on, but no employee is assigned to it.',
          action: 'Assign it to someone in Autonomy, Runtimes, or turn it off.',
          refs: [profile.id],
        }),
      );
    }
    if (profile.enabled && profile.lastHealthStatus === 'error') {
      findings.push(
        makeFinding({
          id: `runtime-profiles.${profile.id}.health-error`,
          severity: 'blocked',
          title: `${profile.name} does not work`,
          detail: profile.lastHealthMessage ?? 'The last check of this runtime failed.',
          action: 'Correct its setup in Autonomy, Runtimes, then check it again.',
          refs: [profile.id],
        }),
      );
    } else if (
      profile.enabled &&
      (profile.lastHealthStatus === 'warning' || profile.lastHealthStatus === 'unknown')
    ) {
      findings.push(
        makeFinding({
          id: `runtime-profiles.${profile.id}.health-${profile.lastHealthStatus}`,
          severity: 'warning',
          title:
            profile.lastHealthStatus === 'unknown'
              ? `${profile.name} has not been checked`
              : `${profile.name} works with a warning`,
          detail: profile.lastHealthMessage ?? 'Check that it works before employees rely on it.',
          action: 'Check it in Autonomy, Runtimes.',
          refs: [profile.id],
        }),
      );
    }
  }

  return findings;
}

async function checkRuntimeSecrets(ctx: DoctorContext): Promise<AutonomyDoctorFinding[]> {
  const findings: AutonomyDoctorFinding[] = [];

  for (const profile of ctx.profiles) {
    const secretRefs = collectRuntimeSecretRefs(
      profile.config,
      `runtimeProfiles.${profile.id}.config`,
    );
    const inlineSecrets = collectInlineSensitiveValues(
      profile.config,
      `runtimeProfiles.${profile.id}.config`,
    );

    for (const inline of inlineSecrets) {
      findings.push(
        makeFinding({
          id: `runtime-secrets.${profile.id}.inline.${inline.key}`,
          severity: 'blocked',
          title: `${profile.name} keeps a secret in plain text`,
          detail: `The value of ${inline.path} is readable by anyone who can open the database.`,
          action: 'Save the value in the system keychain and refer to it from the runtime.',
          refs: [profile.id, inline.path],
        }),
      );
    }

    for (const { path, ref } of secretRefs) {
      const value = await ctx.deps.secretsStore.getApiKey(ref.providerId);
      if (!value) {
        findings.push(
          makeFinding({
            id: `runtime-secrets.${profile.id}.missing.${ref.providerId}.${ref.key}`,
            severity: 'blocked',
            title: `${profile.name} is missing a secret`,
            detail: `${path} refers to ${ref.key} of ${ref.providerId}, which is not in the system keychain.`,
            action: 'Add it in Settings, Providers.',
            refs: [profile.id, path],
          }),
        );
      }
    }
  }

  return findings;
}

function checkRuntimeSessions(ctx: DoctorContext): AutonomyDoctorFinding[] {
  const findings: AutonomyDoctorFinding[] = [];
  for (const session of ctx.snapshot.sessions) {
    if (session.status === 'blocked' || session.status === 'stale') {
      findings.push(
        makeFinding({
          id: `runtime-sessions.${session.id}.${session.status}`,
          severity: 'warning',
          title: `Runtime session ${session.status}`,
          detail: session.failureReason ?? 'It stopped reporting and may need you to look at it.',
          action: 'Recover it in Autonomy, Runtimes.',
          refs: [session.id],
        }),
      );
    }
    if (session.status === 'failed' || session.status === 'offline') {
      findings.push(
        makeFinding({
          id: `runtime-sessions.${session.id}.${session.status}`,
          severity: 'blocked',
          title: `Runtime session ${session.status}`,
          detail: session.failureReason ?? 'It ended without finishing its work.',
          action: 'Find out why in Audit before you start it again.',
          refs: [session.id],
        }),
      );
    }
    if (
      session.leaseExpiresAt !== null &&
      session.leaseExpiresAt <= ctx.now &&
      (session.status === 'starting' ||
        session.status === 'idle' ||
        session.status === 'working' ||
        session.status === 'blocked')
    ) {
      findings.push(
        makeFinding({
          id: `runtime-sessions.${session.id}.expired-lease`,
          severity: 'warning',
          title: 'A runtime session ran out of time',
          detail: 'It is still shown as running, but it stopped reporting.',
          action: 'Refresh Autonomy, Runtimes, then recover the work if needed.',
          refs: [session.id],
        }),
      );
    }
  }

  return findings;
}

function checkTicketCheckouts(ctx: DoctorContext): AutonomyDoctorFinding[] {
  const findings = ctx.snapshot.activeCheckouts
    .filter((checkout) => checkout.expiresAt <= ctx.now)
    .map((checkout) =>
      makeFinding({
        id: `ticket-checkouts.${checkout.id}.expired`,
        severity: 'blocked' as const,
        title: 'A ticket is held past its time',
        detail: 'The runtime that took it stopped reporting, so nobody else can pick it up.',
        action: 'Refresh Autonomy, Runtimes to release it.',
        refs: [checkout.id, checkout.ticketId],
      }),
    );

  return findings;
}

function checkWorkspacePaths(ctx: DoctorContext): AutonomyDoctorFinding[] {
  const findings: AutonomyDoctorFinding[] = [];

  for (const session of ctx.snapshot.sessions) {
    if (session.workspacePath && !ctx.pathExists(session.workspacePath)) {
      findings.push(
        makeFinding({
          id: `workspace-paths.session.${session.id}`,
          severity: 'blocked',
          title: 'The folder of a runtime session is gone',
          detail: `${session.workspacePath} is not on this computer.`,
          action: 'Recover the session in Autonomy, Runtimes.',
          refs: [session.id, session.workspacePath],
        }),
      );
    }
  }

  for (const profile of ctx.profiles) {
    const workingDirectory = profile.config?.workingDirectory;
    if (typeof workingDirectory === 'string' && workingDirectory.trim().length > 0) {
      if (!ctx.pathExists(workingDirectory)) {
        findings.push(
          makeFinding({
            id: `workspace-paths.profile.${profile.id}`,
            severity: 'warning',
            title: `${profile.name} has no working folder`,
            detail: `${workingDirectory} is not on this computer.`,
            action: 'Choose another folder in Autonomy, Runtimes.',
            refs: [profile.id, workingDirectory],
          }),
        );
      }
    }
  }

  return findings;
}

function checkMcpHealth(ctx: DoctorContext): AutonomyDoctorFinding[] {
  const servers = ctx.deps.mcpServersRepo.listByCompany(ctx.companyId);
  const enabled = servers.filter((server) => server.enabled);
  const findings = enabled
    .filter((server) => {
      const health = server.lastHealth?.toLowerCase() ?? '';
      return health.includes('error') || health.includes('failed') || health.includes('unhealthy');
    })
    .map((server) =>
      makeFinding({
        id: `mcp-health.${server.id}`,
        severity: 'warning' as const,
        title: `${server.name} is not responding properly`,
        detail: server.lastHealth ?? 'The last check of this MCP server failed.',
        action: 'Test it in Settings, Extensions, or turn it off.',
        refs: [server.id],
      }),
    );

  return findings;
}

async function checkProviderHealth(ctx: DoctorContext): Promise<AutonomyDoctorFinding[]> {
  const providers = ctx.deps.providersService.list();
  const findings: AutonomyDoctorFinding[] = [];
  for (const provider of providers.filter((candidate) => candidate.enabled)) {
    const configured = await ctx.deps.providersService.isConfigured(provider.id);
    if (!configured) {
      findings.push(
        makeFinding({
          id: `provider-health.${provider.id}.unconfigured`,
          severity: provider.privacyTier === 'local' ? 'warning' : 'blocked',
          title: `${provider.name} is on but not set up`,
          detail: 'Work sent to it will fail.',
          action:
            provider.privacyTier === 'local'
              ? 'Start the local provider or disable it until it is available.'
              : 'Add the provider API key or disable this provider.',
          refs: [provider.id],
        }),
      );
    }
    if (!provider.defaultModel && provider.kind !== 'ollama') {
      findings.push(
        makeFinding({
          id: `provider-health.${provider.id}.model`,
          severity: 'warning',
          title: `${provider.name} has no default model`,
          detail: 'Only employees with a model of their own can use it.',
          action: 'Set a default model in Settings, Providers.',
          refs: [provider.id],
        }),
      );
    }
  }

  return findings;
}

function checkBudgetBlockers(ctx: DoctorContext): AutonomyDoctorFinding[] {
  const overview = ctx.deps.budgetGovernanceService.getOverview(ctx.companyId);
  const findings: AutonomyDoctorFinding[] = [];
  if (overview.exceededCount > 0) {
    findings.push(
      makeFinding({
        id: 'budget-blockers.exceeded',
        severity: 'blocked',
        title: 'A budget is used up',
        detail: `${count(overview.exceededCount, 'budget')} over the limit. Work charged there is stopped.`,
        action: 'Raise the limit in Autonomy, Budgets, or wait for the next period.',
      }),
    );
  }
  if (overview.pendingApprovalCount > 0) {
    findings.push(
      makeFinding({
        id: 'budget-blockers.pending-approvals',
        severity: 'warning',
        title: 'Spending is waiting for approval',
        detail: `${count(overview.pendingApprovalCount, 'request')} waiting for you.`,
        action: 'Decide in Autonomy, Approvals.',
      }),
    );
  }
  if (overview.warningCount > 0) {
    findings.push(
      makeFinding({
        id: 'budget-blockers.warnings',
        severity: 'warning',
        title: 'A budget is running low',
        detail: `${count(overview.warningCount, 'budget')} past the warning level.`,
        action: 'See what was spent in Autonomy, Budgets.',
      }),
    );
  }

  return findings;
}

/** In the order the report lists them. */
export const DOCTOR_CHECKS: Record<AutonomyDoctorCheckId, DoctorCheck> = {
  'db-integrity': checkDbIntegrity,
  migrations: checkMigrations,
  'backup-posture': checkBackupPosture,
  'runtime-profiles': checkRuntimeProfiles,
  'runtime-secrets': checkRuntimeSecrets,
  'runtime-sessions': checkRuntimeSessions,
  'ticket-checkouts': checkTicketCheckouts,
  'workspace-paths': checkWorkspacePaths,
  'mcp-health': checkMcpHealth,
  'provider-health': checkProviderHealth,
  'budget-blockers': checkBudgetBlockers,
};
