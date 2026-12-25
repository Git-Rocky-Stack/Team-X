import type { AutonomyDoctorCheckId } from '@team-x/shared-types';

/** What each check covers, and what it means when it has nothing to report. */
export const DOCTOR_CHECKS: Record<AutonomyDoctorCheckId, { label: string; clear: string }> = {
  'db-integrity': { label: 'Database', clear: 'The database file is intact.' },
  migrations: { label: 'Database tables', clear: 'Every table this version needs is present.' },
  'backup-posture': { label: 'Backups', clear: 'The latest backup is recent and complete.' },
  'runtime-profiles': { label: 'Runtimes', clear: 'Every runtime is set up and assigned.' },
  'runtime-secrets': {
    label: 'Runtime secrets',
    clear: 'No runtime keeps a secret in plain text.',
  },
  'runtime-sessions': { label: 'Runtime sessions', clear: 'No session is stuck.' },
  'ticket-checkouts': { label: 'Held tickets', clear: 'No ticket is held past its time.' },
  'workspace-paths': { label: 'Working folders', clear: 'Every working folder is reachable.' },
  'mcp-health': { label: 'MCP servers', clear: 'No enabled server reports a fault.' },
  'provider-health': { label: 'Providers', clear: 'Every enabled provider is configured.' },
  'budget-blockers': { label: 'Budgets', clear: 'No budget is holding work back.' },
};
