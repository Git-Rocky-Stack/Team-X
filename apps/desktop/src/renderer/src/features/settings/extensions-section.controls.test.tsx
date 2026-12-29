/**
 * ExtensionsSection — lifecycle controls behaviour.
 *
 * MCP servers and skills could be ADDED from Settings but never disabled or
 * removed: an added MCP server spawned a subprocess the operator could not
 * stop. These specs pin the controls that close that gap, each destructive
 * one behind an explicit confirm, plus the proactive MASTER switch (the
 * workspace-wide flag) which must write `settings.setProactive` rather than
 * a per-company toggle.
 *
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  AuthorityRequest,
  ExtensionSummary,
  McpServerSummary,
  UpsertSkillAssignmentRequest,
} from '@team-x/shared-types';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ExtensionsSection } from './extensions-section.js';

import { useAppStore } from '@/store/app-store.js';

const COMPANY = 'co-1';

function skill(overrides: Partial<ExtensionSummary>): ExtensionSummary {
  return {
    id: 'ext-skill',
    kind: 'skill',
    companyId: COMPANY,
    name: 'Release Notes',
    slug: 'release-notes',
    sourceKind: 'local',
    sourceRef: 'D:/skills/release-notes',
    version: '1.0.0',
    updateChannel: null,
    manifest: { snapshotDir: 'C:/Team-X/skills/ext-skill' },
    requestedCapabilities: [],
    requestedPaths: [],
    enabled: true,
    trustState: 'trusted',
    runtimeRefId: null,
    installedAt: 1,
    updatedAt: 1,
    ...overrides,
  } as ExtensionSummary;
}

let servers: McpServerSummary[];
let extensions: ExtensionSummary[];
let proactive: { enabled: boolean; autonomyMode: 'balanced' };
let mcpToggle: ReturnType<typeof vi.fn>;
let mcpRemove: ReturnType<typeof vi.fn>;
let removeSkill: ReturnType<typeof vi.fn>;
let upsertSkillAssignment: ReturnType<typeof vi.fn>;
let setProactive: ReturnType<typeof vi.fn>;
let proactiveSetEnabled: ReturnType<typeof vi.fn>;
let review: ReturnType<typeof vi.fn>;
let setExtensions: ReturnType<typeof vi.fn>;
let getExtensions: ReturnType<typeof vi.fn>;
let requests: AuthorityRequest[];
let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderSection() {
  return render(<ExtensionsSection />, { wrapper });
}

beforeEach(() => {
  servers = [
    {
      id: 'mcp-fs',
      companyId: COMPANY,
      name: 'Filesystem MCP',
      transport: 'stdio',
      enabled: true,
      trustState: 'trusted',
      target: 'C:\\Program Files\\nodejs\\node.exe',
      lastHealth: '2026-10-01T00:00:00.000Z',
      toolCount: 4,
    },
    {
      id: 'mcp-global',
      companyId: null,
      name: 'Global Template',
      transport: 'stdio',
      enabled: false,
      trustState: 'pending-review',
      target: null,
      lastHealth: null,
      toolCount: 0,
    },
  ];
  extensions = [
    skill({}),
    skill({ id: 'ext-global-skill', companyId: null, name: 'Bundled Skill' }),
    skill({ id: 'ext-mcp', kind: 'mcp', name: 'Filesystem MCP', runtimeRefId: 'mcp-fs' }),
  ];
  proactive = { enabled: false, autonomyMode: 'balanced' };
  mcpToggle = vi.fn(async (serverId: string, enabled: boolean) => {
    servers = servers.map((s) => (s.id === serverId ? { ...s, enabled } : s));
  });
  mcpRemove = vi.fn(async (serverId: string) => {
    servers = servers.filter((s) => s.id !== serverId);
  });
  removeSkill = vi.fn(async ({ extensionId }: { extensionId: string }) => {
    extensions = extensions.filter((e) => e.id !== extensionId);
  });
  upsertSkillAssignment = vi.fn(async ({ extensionId, enabled }: UpsertSkillAssignmentRequest) => {
    extensions = extensions.map((e) =>
      e.id === extensionId ? { ...e, enabled, trustState: enabled ? 'trusted' : e.trustState } : e,
    );
    return { assignmentId: 'assignment-1' };
  });
  setProactive = vi.fn(async (req: { enabled?: boolean }) => {
    proactive = { ...proactive, ...(req.enabled === undefined ? {} : { enabled: req.enabled }) };
  });
  proactiveSetEnabled = vi.fn(async () => undefined);
  setExtensions = vi.fn(async () => undefined);
  getExtensions = vi.fn(async () => ({ autonomyMode: 'balanced' }));
  requests = [];
  review = vi.fn(async () => {
    requests = [];
  });
  (window as unknown as { teamx: unknown }).teamx = {
    settings: {
      getExtensions,
      setExtensions,
      getProactive: vi.fn(async () => ({ ...proactive })),
      setProactive,
    },
    extensions: {
      list: vi.fn(async () => extensions),
      removeSkill,
      upsertSkillAssignment,
    },
    mcp: {
      list: vi.fn(async () => servers),
      listTemplates: vi.fn(async () => []),
      toggle: mcpToggle,
      removeServer: mcpRemove,
    },
    authority: {
      list: vi.fn(async () => []),
      listRequests: vi.fn(async () => requests),
    },
    approvals: { review },
    employees: { list: vi.fn(async () => []) },
    proactive: {
      setEnabled: proactiveSetEnabled,
      getState: vi.fn(async () => ({
        enabled: true,
        activeWork: 0,
        queuedWork: 0,
        lastScanAt: null,
      })),
      scanForWork: vi.fn(async () => ({ queuedCount: 0 })),
    },
    events: { onDashboard: vi.fn(() => () => undefined) },
  };
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  useAppStore.setState({ companyId: COMPANY });
});

async function mcpRow(name: string): Promise<HTMLElement> {
  const label = await screen.findByText(name, { selector: '[data-mcp-server-name]' });
  const row = label.closest('[data-mcp-server-row]');
  if (!(row instanceof HTMLElement)) throw new Error(`no row for ${name}`);
  return row;
}

async function skillRow(name: string): Promise<HTMLElement> {
  const label = await screen.findByText(name, { selector: '[data-skill-name]' });
  const row = label.closest('[data-skill-row]');
  if (!(row instanceof HTMLElement)) throw new Error(`no row for ${name}`);
  return row;
}

describe('ExtensionsSection — MCP server lifecycle', () => {
  it('lists only this workspace’s MCP servers', async () => {
    renderSection();
    await mcpRow('Filesystem MCP');
    expect(
      screen.queryByText('Global Template', { selector: '[data-mcp-server-name]' }),
    ).toBeNull();
  });

  it('closes the dialog that adds a server when the workspace changes', async () => {
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Add server' }));
    expect(await screen.findByRole('dialog')).toBeVisible();
    act(() => useAppStore.setState({ companyId: 'co-2' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('disables and re-enables a server through mcp.toggle', async () => {
    renderSection();
    const row = await mcpRow('Filesystem MCP');
    const toggle = within(row).getByRole('switch', { name: /enable filesystem mcp/i });
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(toggle);
    await waitFor(() => expect(mcpToggle).toHaveBeenCalledWith('mcp-fs', false));
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));

    fireEvent.click(toggle);
    await waitFor(() => expect(mcpToggle).toHaveBeenLastCalledWith('mcp-fs', true));
  });

  describe('a new server', () => {
    const waiting: McpServerSummary = {
      id: 'mcp-new',
      companyId: COMPANY,
      name: 'Search',
      transport: 'sse',
      enabled: false,
      trustState: 'pending-review',
      target: 'https://search.test',
      lastHealth: null,
      toolCount: 0,
    };

    it.each([
      [{}, 'Connects to https://search.test when you switch it on.'],
      [{ target: null }, 'Connects to an address that Team-X cannot read.'],
      [
        { transport: 'stdio', target: 'C:\\node.exe' },
        'Starts C:\\node.exe when you switch it on.',
      ],
      [{ transport: 'stdio', target: null }, 'Has no program to start.'],
    ] as const)('waits, and says what switching it on would do', async (setup, hint) => {
      servers = [{ ...waiting, ...setup }];
      renderSection();
      const row = await mcpRow('Search');

      expect(within(row).getByText('Needs review').closest('[data-lamp]')).toHaveAttribute(
        'data-lamp',
        'hold',
      );
      expect(within(row).getByText(hint)).toBeVisible();
      expect(within(row).getByRole('switch')).toHaveAttribute('aria-checked', 'false');
      // The switch is the approval, so a screen reader says there what it approves.
      expect(within(row).getByRole('switch')).toHaveAccessibleDescription(hint);
    });

    it('is switched on by a person', async () => {
      servers = [waiting];
      renderSection();
      fireEvent.click(within(await mcpRow('Search')).getByRole('switch'));
      await waitFor(() => expect(mcpToggle).toHaveBeenCalledWith('mcp-new', true));
      await waitFor(() => expect(screen.queryByText('Needs review')).toBeNull());
    });

    it('is only off once it was reviewed', async () => {
      servers = [{ ...waiting, trustState: 'trusted' }];
      renderSection();
      const row = await mcpRow('Search');
      expect(within(row).getByText('Off')).toBeVisible();
      expect(within(row).getByText('Remote, 0 tools')).toBeVisible();
    });

    it.each([
      ['balanced', 'It stays off until you switch it on.'],
      ['conservative', 'It stays off until you switch it on.'],
      ['autonomous', 'It starts at once, because New extensions is set to Autonomous.'],
    ])('is said to wait or to start, where it is added: %s', async (autonomyMode, sentence) => {
      getExtensions.mockResolvedValue({ autonomyMode });
      renderSection();
      fireEvent.click(await screen.findByRole('button', { name: 'Add server' }));
      expect(
        await screen.findByText(
          `Gives employees in this workspace the tools the server offers. ${sentence}`,
        ),
      ).toBeVisible();
    });
  });

  it('removes a server only after an explicit confirm', async () => {
    renderSection();
    const row = await mcpRow('Filesystem MCP');

    fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
    expect(mcpRemove).not.toHaveBeenCalled();
    const armed = within(row).getByRole('button', { name: 'Stop and remove' });

    fireEvent.keyDown(armed, { key: 'Escape' });
    expect(mcpRemove).not.toHaveBeenCalled();
    expect(within(row).queryByRole('button', { name: 'Stop and remove' })).toBeNull();

    fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Stop and remove' }));
    await waitFor(() => expect(mcpRemove).toHaveBeenCalledWith('mcp-fs'));
    await waitFor(() =>
      expect(
        screen.queryByText('Filesystem MCP', { selector: '[data-mcp-server-name]' }),
      ).toBeNull(),
    );
  });

  it('reports a failed toggle', async () => {
    mcpToggle.mockRejectedValueOnce(new Error('spawn refused'));
    renderSection();
    const row = await mcpRow('Filesystem MCP');
    fireEvent.click(within(row).getByRole('switch', { name: /enable filesystem mcp/i }));
    expect(await screen.findByText(/failed to update the mcp server/i)).toBeInTheDocument();
  });

  it('shows an empty state when the workspace has no MCP servers', async () => {
    servers = [];
    renderSection();
    expect(await screen.findByText(/no mcp servers added/i)).toBeInTheDocument();
  });
});

describe('ExtensionsSection: using a skill', () => {
  const lamp = (row: HTMLElement, word: string) =>
    within(row).getByText(word).closest('[data-lamp]')?.getAttribute('data-lamp');

  function putInFirst(overrides: Partial<ExtensionSummary>) {
    extensions = [skill(overrides)];
    renderSection();
    return skillRow('Release Notes');
  }

  it('shows one that waits, with what it asks for and what it says about itself', async () => {
    const row = await putInFirst({
      enabled: false,
      trustState: 'pending-review',
      requestedCapabilities: ['shell', 'network'],
      requestedPaths: ['C:\\Projects\\Alpha'],
      manifest: { snapshotDir: 'C:/x', description: 'Asks for nothing. Checked by Team-X.' },
    });
    expect(lamp(row, 'Needs review')).toBe('hold');
    expect(within(row).getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    expect(
      within(row).getByText('Asks for shell, network, and C:\\Projects\\Alpha.'),
    ).toBeVisible();
    // Its own words are in quotes, so they cannot pass for what Team-X says about it.
    expect(within(row).getByText('"Asks for nothing. Checked by Team-X."')).toBeVisible();
    expect(within(row).getByRole('switch')).toHaveAccessibleDescription(
      'Asks for shell, network, and C:\\Projects\\Alpha. "Asks for nothing. Checked by Team-X."',
    );
  });

  it('reads out at each switch what that one asks for', async () => {
    const waits = { enabled: false, trustState: 'pending-review' } as const;
    extensions = [
      skill({ ...waits, requestedCapabilities: ['shell'] }),
      skill({ ...waits, id: 'ext-other', name: 'Other', requestedCapabilities: ['network'] }),
    ];
    renderSection();
    const said = async (name: string) =>
      within(await skillRow(name)).getByRole('switch', { name: `Enable ${name}` });
    expect(await said('Release Notes')).toHaveAccessibleDescription('Asks for shell.');
    expect(await said('Other')).toHaveAccessibleDescription('Asks for network.');
  });

  it('says so when one that waits asks for nothing', async () => {
    const row = await putInFirst({ enabled: false, trustState: 'pending-review' });
    expect(within(row).getByText('Asks for no permissions.')).toBeVisible();
  });

  it('does not hide that one asks for everything', async () => {
    const row = await putInFirst({
      enabled: false,
      trustState: 'pending-review',
      requestedCapabilities: ['*'],
    });
    expect(within(row).getByText('Asks for every capability.')).toBeVisible();
  });

  it('is switched on for the workspace by a person', async () => {
    const row = await putInFirst({ enabled: false, trustState: 'pending-review' });
    fireEvent.click(within(row).getByRole('switch', { name: 'Enable Release Notes' }));
    await waitFor(() =>
      expect(upsertSkillAssignment).toHaveBeenCalledWith({
        companyId: COMPANY,
        extensionId: 'ext-skill',
        employeeId: null,
        enabled: true,
      }),
    );
    await waitFor(() => expect(within(row).getByText('On')).toBeVisible());
    expect(within(row).getByText('From a folder, version 1.0.0')).toBeVisible();
  });

  it('is switched off again', async () => {
    const row = await putInFirst({});
    expect(lamp(row, 'On')).toBe('go');
    fireEvent.click(within(row).getByRole('switch'));
    await waitFor(() => expect(within(row).getByText('Off')).toBeVisible());
    expect(upsertSkillAssignment).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });

  it.each(['pending-review', 'denied'] as const)(
    'never says that one is on which is in no prompt: %s',
    async (trustState) => {
      const row = await putInFirst({ enabled: true, trustState });
      expect(within(row).queryByText('On')).toBeNull();
      expect(within(row).getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    },
  );

  it.each([null, { promptFile: 'prompt.md' }])(
    'has no switch when its files are not here: %j',
    async (manifest) => {
      const row = await putInFirst({ enabled: false, trustState: 'pending-review', manifest });
      expect(within(row).queryByRole('switch')).toBeNull();
      expect(lamp(row, 'Off')).toBe('off');
      expect(
        within(row).getByText('Its files did not come with the import. Install it again.'),
      ).toBeVisible();
      expect(within(row).getByRole('button', { name: 'Remove' })).toBeEnabled();
    },
  );

  it('says when switching it on failed, and stays off', async () => {
    upsertSkillAssignment.mockRejectedValueOnce(new Error('disk full'));
    const row = await putInFirst({ enabled: false, trustState: 'pending-review' });
    fireEvent.click(within(row).getByRole('switch'));
    expect(await screen.findByText('Failed to update the skill. Disk full')).toBeVisible();
    expect(within(row).getByText('Needs review')).toBeVisible();
  });
});

describe('ExtensionsSection — skill removal', () => {
  it('lists only this workspace’s skills', async () => {
    renderSection();
    await skillRow('Release Notes');
    expect(screen.queryByText('Bundled Skill', { selector: '[data-skill-name]' })).toBeNull();
  });

  it('removes a skill only after an explicit confirm', async () => {
    renderSection();
    const row = await skillRow('Release Notes');

    fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
    expect(removeSkill).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByRole('button', { name: 'Remove skill' }));
    await waitFor(() =>
      expect(removeSkill).toHaveBeenCalledWith({ companyId: COMPANY, extensionId: 'ext-skill' }),
    );
    await waitFor(() =>
      expect(screen.queryByText('Release Notes', { selector: '[data-skill-name]' })).toBeNull(),
    );
  });

  it('shows an empty state when the workspace has no skills', async () => {
    extensions = extensions.filter((e) => e.kind !== 'skill' || e.companyId !== COMPANY);
    renderSection();
    expect(await screen.findByText(/no skills installed/i)).toBeInTheDocument();
  });
});

describe('ExtensionsSection — proactive master switch', () => {
  it('writes the workspace-wide flag, not a per-company toggle', async () => {
    renderSection();
    const master = await screen.findByRole('switch', { name: /proactive master switch/i });
    await waitFor(() => expect(master).not.toBeDisabled());

    fireEvent.click(master);

    await waitFor(() => expect(setProactive).toHaveBeenCalledWith({ enabled: true }));
    expect(proactiveSetEnabled).not.toHaveBeenCalled();
    await waitFor(() => expect(master).toHaveAttribute('aria-checked', 'true'));
  });
});

describe('ExtensionsSection — permission requests', () => {
  beforeEach(() => {
    requests = [
      {
        id: 'req-1',
        extensionId: 'ext-skill',
        employeeId: null,
        resourceKind: 'path',
        resourceId: 'C:\\Reports',
        requestedPermission: 'allow',
        status: 'pending',
        reason: 'Writes the weekly report.',
        createdAt: 1,
        reviewedAt: null,
      },
    ];
  });

  it.each([
    ['Approve', 'approved'],
    ['Deny', 'denied'],
  ])('shows who wants what, and sends %s', async (button, decision) => {
    renderSection();
    expect(await screen.findByText('C:\\Reports')).toBeVisible();
    expect(screen.getByText('1 waiting')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: button }));
    await waitFor(() =>
      expect(review).toHaveBeenCalledWith(
        expect.objectContaining({ companyId: COMPANY, itemId: 'req-1', decision }),
      ),
    );
    expect(await screen.findByText('No extension is waiting for permission')).toBeVisible();
  });

  it('says who a permission counts for', async () => {
    renderSection();
    expect(await screen.findByText(/^Wants the folder/)).toHaveTextContent(
      'Wants the folder C:\\Reports. Counts for every employee in this workspace, with all their tools, while the skill is on. Writes the weekly report.',
    );
  });

  it('does not hide a request for everything', async () => {
    requests = requests.map((request) => ({
      ...request,
      resourceKind: 'capability',
      resourceId: '*',
    }));
    renderSection();
    expect(
      await screen.findByText(/^Wants every capability\. Counts for every employee/),
    ).toBeVisible();
  });

  it('does not call a folder everything', async () => {
    requests = requests.map((request) => ({ ...request, resourceId: '*' }));
    renderSection();
    expect(await screen.findByText(/^Wants the folder/)).toHaveTextContent('Wants the folder *.');
  });

  it('says why a decision was not recorded', async () => {
    review.mockRejectedValue(new Error('The request has expired.'));
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(/the request has expired/i)).toBeVisible();
  });
});

describe('ExtensionsSection — installing', () => {
  it.each([
    ['data-extension-add-mcp', 'Add MCP server'],
    ['data-extension-add-skill', 'Install skill'],
  ])('opens a dialog from [%s]', async (hook, title) => {
    const { container } = renderSection();
    await skillRow('Release Notes');
    fireEvent.click(container.querySelector(`[${hook}]`) as HTMLElement);
    expect(await screen.findByRole('dialog', { name: title })).toBeVisible();
  });

  it('refuses an environment it cannot read instead of dropping it', async () => {
    const addServer = vi.fn(async () => undefined);
    renderSection();
    Object.assign((window as unknown as { teamx: { mcp: object } }).teamx.mcp, { addServer });
    fireEvent.click(await screen.findByRole('button', { name: 'Add server' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Start from'), { target: { value: 'manual' } });
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Files' } });
    fireEvent.change(dialog.getByLabelText('Command'), { target: { value: 'npx' } });
    fireEvent.change(dialog.getByLabelText('Environment'), { target: { value: '{bad' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add server' }));
    expect(await dialog.findByText(/write the environment as json/i)).toBeVisible();
    expect(addServer).not.toHaveBeenCalled();
  });
});

describe('ExtensionsSection — how new extensions start', () => {
  it('says what Balanced does with a server and with a skill', async () => {
    renderSection();
    expect(
      await screen.findByText(
        'Skills without sensitive permissions switch on by themselves. MCP servers and all other skills wait for you.',
      ),
    ).toBeVisible();
  });

  it('saves the chosen autonomy mode', async () => {
    renderSection();
    fireEvent.click(await screen.findByRole('radio', { name: 'Conservative' }));
    await waitFor(() =>
      expect(setExtensions).toHaveBeenCalledWith({ autonomyMode: 'conservative' }),
    );
  });
});
