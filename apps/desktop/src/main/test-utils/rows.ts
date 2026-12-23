import type { CompanyRow } from '../db/repos/companies.js';
import type { EmployeeRow } from '../db/repos/employees.js';

/** A running workspace that is not linked to the cloud. */
export function makeCompanyRow(overrides: Partial<CompanyRow> = {}): CompanyRow {
  return {
    id: 'co-1',
    name: 'Strategia-X',
    slug: 'strategia-x',
    createdAt: 1_700_000_000_000,
    settingsJson: '{}',
    icon: null,
    theme: 'dark',
    status: 'running',
    workspaceOriginId: null,
    companyOriginId: null,
    cloudWorkspaceId: null,
    cloudTenantId: null,
    cloudLinkState: 'unlinked',
    linkedDeviceId: null,
    lastSyncedCursorJson: null,
    lastSnapshotId: null,
    lastSyncAt: null,
    lastSyncError: null,
    ...overrides,
  };
}

/** An idle engineer without tool or model preferences. */
export function makeEmployeeRow(overrides: Partial<EmployeeRow> = {}): EmployeeRow {
  return {
    id: 'emp-1',
    companyId: 'co-1',
    rolePackId: 'strategia-official',
    roleId: 'senior-fullstack-engineer',
    roleMdSha: 'a'.repeat(64),
    level: 'ic',
    name: 'Employee',
    title: 'Senior Fullstack Engineer',
    status: 'idle',
    modelPref: null,
    providerPref: null,
    toolsAllowedJson: '[]',
    toolsDeniedJson: '[]',
    avatar: null,
    isSystem: false,
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}
