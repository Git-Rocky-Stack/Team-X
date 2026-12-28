/**
 * What an operator sees and changes in Extension permissions: the presets, the
 * full list of permissions in force, and the folder form. The preset rules are
 * covered on their own in extension-presets.test.ts.
 *
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import type { AuthorityGrant, ChangeAuthorityGrantsRequest } from '@team-x/shared-types';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { EXTENSION_PRESETS, type ExtensionPreset } from './extension-presets.js';
import { PermissionsSection } from './permissions-section.js';
import { renderWithBridge } from './test-kit.js';

import { useAppStore } from '@/store/app-store.js';

const COMPANY = 'co-1';

function grant(id: string, overrides: Partial<AuthorityGrant>): AuthorityGrant {
  return {
    id,
    scopeKind: 'company',
    scopeId: COMPANY,
    resourceKind: 'capability',
    resourceId: 'filesystem.read',
    permission: 'allow',
    metadata: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

const preset = (name: ExtensionPreset) =>
  EXTENSION_PRESETS[name].grants.map((entry) => grant(`${name}:${entry.resourceId}`, entry));

let grants: AuthorityGrant[];
const list = vi.fn();
const create = vi.fn();
const change = vi.fn();
const remove = vi.fn();
const selectDirectory = vi.fn();

beforeEach(() => {
  grants = [];
  list.mockReset().mockImplementation(async () => [...grants]);
  create.mockReset().mockImplementation(async (request: Partial<AuthorityGrant>) => {
    grants.push(grant(`new-${grants.length}`, request));
  });
  change.mockReset().mockImplementation(async (request: ChangeAuthorityGrantsRequest) => {
    grants = [
      ...grants.filter(({ id }) => !request.remove.includes(id)),
      ...request.add.map((entry) => grant(`new-${entry.resourceId}`, entry)),
    ];
  });
  remove.mockReset().mockImplementation(async (grantId: string) => {
    grants = grants.filter(({ id }) => id !== grantId);
  });
  selectDirectory.mockReset().mockResolvedValue({ canceled: false, folderPath: 'D:\\Work' });
  useAppStore.setState({ companyId: COMPANY });
});

function renderSection() {
  return renderWithBridge(<PermissionsSection />, {
    authority: { list, create, change, delete: remove },
    employees: { list: async () => [{ id: 'emp-1', name: 'Iris' }] },
    extensions: { list: async () => [{ id: 'ext-1', name: 'Release Notes' }] },
    system: { selectDirectory },
  });
}

async function row(container: HTMLElement, grantId: string): Promise<HTMLElement> {
  return waitFor(() => {
    const found = container.querySelector<HTMLElement>(`[data-authority-grant="${grantId}"]`);
    if (!found) throw new Error(`no row for ${grantId}`);
    return found;
  });
}

describe('PermissionsSection presets', () => {
  it('offers Safe, Standard and Advanced, with the one in force pressed', async () => {
    grants = preset('standard');
    renderSection();
    expect(await screen.findByRole('radio', { name: 'Standard' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Safe' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Advanced' })).not.toBeChecked();
    expect(screen.getByText(EXTENSION_PRESETS.standard.hint)).toBeVisible();
  });

  it('presses none when the permissions match no preset', async () => {
    renderSection();
    expect(await screen.findByText(/no preset matches/i)).toBeVisible();
    for (const pad of screen.getAllByRole('radio')) expect(pad).not.toBeChecked();
  });

  it('swaps one preset for another and leaves an employee’s own permission alone', async () => {
    grants = [
      ...preset('safe'),
      grant('own', { scopeKind: 'employee', scopeId: 'emp-1', resourceId: 'shell' }),
    ];
    renderSection();
    fireEvent.click(await screen.findByRole('radio', { name: 'Advanced' }));

    await waitFor(() => expect(screen.getByRole('radio', { name: 'Advanced' })).toBeChecked());
    // In one step, so that nothing can fail half way.
    expect(change.mock.calls.map(([request]) => request)).toEqual([
      {
        companyId: COMPANY,
        remove: preset('safe').map(({ id }) => id),
        add: [{ resourceKind: 'capability', resourceId: '*', permission: 'allow' }],
      },
    ]);
    expect(grants.map(({ id }) => id)).toContain('own');
  });

  it('cannot be changed again while a preset is being applied', async () => {
    change.mockReturnValue(new Promise(() => undefined));
    renderSection();
    fireEvent.click(await screen.findByRole('radio', { name: 'Safe' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Advanced' })).toBeDisabled());
  });

  it('says why a preset could not be applied', async () => {
    grants = preset('advanced');
    change.mockRejectedValue(new Error('The database is locked.'));
    renderSection();
    fireEvent.click(await screen.findByRole('radio', { name: 'Safe' }));
    expect(await screen.findByText(/the database is locked/i)).toBeVisible();
    expect(screen.getByText('Not saved')).toBeVisible();
    expect(screen.getByRole('radio', { name: 'Advanced' })).toBeChecked();
  });
});

describe('PermissionsSection web pages', () => {
  const webPages = () => screen.findByRole('switch', { name: 'Open web pages' });
  const network = { resourceId: 'network' };

  it('allows web pages on top of Safe, which stays in force', async () => {
    grants = preset('safe');
    renderSection();
    expect(await webPages()).not.toBeChecked();

    fireEvent.click(await webPages());

    await waitFor(() =>
      expect(change.mock.calls[0]?.[0]).toEqual({
        companyId: COMPANY,
        remove: [],
        add: [{ resourceKind: 'capability', resourceId: 'network', permission: 'allow' }],
      }),
    );
    await waitFor(async () => expect(await webPages()).toBeChecked());
    expect(screen.getByRole('radio', { name: 'Safe' })).toBeChecked();
  });

  it.each(['safe', 'standard'] as const)('says who has them on %s all the same', async (level) => {
    grants = preset(level);
    renderSection();
    expect(
      await screen.findByText(
        `${EXTENSION_PRESETS[level].label} gives web pages only to the CEO, whose role allows them. Pages on this computer and your network stay closed.`,
      ),
    ).toBeVisible();
  });

  it('takes every copy of that permission away again, and no one else’s', async () => {
    grants = [
      ...preset('standard'),
      grant('web-1', network),
      grant('web-2', network),
      grant('own', { ...network, scopeKind: 'employee', scopeId: 'emp-1' }),
    ];
    renderSection();
    fireEvent.click(await webPages());
    await waitFor(async () => expect(await webPages()).not.toBeChecked());
    expect(change.mock.calls[0]?.[0]).toMatchObject({ remove: ['web-1', 'web-2'], add: [] });
  });

  it('is not offered where it would change nothing or take tools away', async () => {
    grants = preset('advanced');
    const { unmount } = renderSection();
    expect(await screen.findByRole('radio', { name: 'Advanced' })).toBeChecked();
    expect(screen.queryByRole('switch', { name: 'Open web pages' })).toBeNull();
    unmount();

    // With no other permission, allowing one thing would limit everyone to it.
    grants = [];
    renderSection();
    expect(await screen.findByText(/no preset matches/i)).toBeVisible();
    expect(screen.queryByRole('switch', { name: 'Open web pages' })).toBeNull();
  });
});

describe('PermissionsSection shell of the CEO', () => {
  const ceoShell = () => screen.findByRole('switch', { name: 'CEO may run shell commands' });
  const denial = { resourceId: 'shell.ceo', permission: 'deny' as const };

  it('is on until someone switches it off, which leaves the level as it was', async () => {
    grants = preset('standard');
    renderSection();
    expect(await ceoShell()).toBeChecked();

    fireEvent.click(await ceoShell());

    await waitFor(() =>
      expect(change.mock.calls[0]?.[0]).toEqual({
        companyId: COMPANY,
        remove: [],
        add: [{ resourceKind: 'capability', ...denial }],
      }),
    );
    await waitFor(async () => expect(await ceoShell()).not.toBeChecked());
    expect(screen.getByRole('radio', { name: 'Standard' })).toBeChecked();
    expect(screen.getByText('Run shell commands as CEO')).toBeVisible();
  });

  it('comes back when it is switched on', async () => {
    grants = [...preset('advanced'), grant('off-1', denial), grant('off-2', denial)];
    renderSection();
    expect(await ceoShell()).not.toBeChecked();
    fireEvent.click(await ceoShell());
    await waitFor(async () => expect(await ceoShell()).toBeChecked());
    expect(change.mock.calls[0]?.[0]).toMatchObject({ remove: ['off-1', 'off-2'], add: [] });
  });

  it('says that Safe has no shell for anyone', async () => {
    grants = preset('safe');
    renderSection();
    expect(await ceoShell()).toBeChecked();
    expect(screen.getByText(/Safe keeps the shell from everyone/)).toBeVisible();
  });

  it('can be set before a level is chosen', async () => {
    renderSection();
    expect(await ceoShell()).toBeEnabled();
  });
});

describe('PermissionsSection list', () => {
  it('names each permission, whom it is for, and whether it allows, asks or denies', async () => {
    grants = [
      grant('g1', { resourceId: 'shell' }),
      grant('g2', { scopeKind: 'employee', scopeId: 'emp-1', permission: 'prompt' }),
      grant('g3', {
        scopeKind: 'extension',
        scopeId: 'ext-1',
        resourceKind: 'path',
        resourceId: 'C:\\Projects',
        permission: 'deny',
      }),
    ];
    const { container } = renderSection();

    const first = within(await row(container, 'g1'));
    expect(first.getByText('Run shell commands')).toBeVisible();
    expect(first.getByText('Capability for the whole workspace')).toBeVisible();
    expect(first.getByText('Allowed')).toBeVisible();

    const second = within(await row(container, 'g2'));
    expect(await second.findByText('Capability for Iris')).toBeVisible();
    expect(second.getByText('Asks first')).toBeVisible();

    const third = within(await row(container, 'g3'));
    expect(third.getByText('C:\\Projects')).toBeVisible();
    expect(await third.findByText('Folder for Release Notes')).toBeVisible();
    expect(third.getByText('Denied')).toBeVisible();
  });

  it('names nobody by id when they are gone', async () => {
    grants = [
      grant('g1', { scopeKind: 'employee', scopeId: 'emp-0123456789' }),
      grant('g2', { scopeKind: 'extension', scopeId: 'ext-0123456789' }),
    ];
    const { container } = renderSection();
    expect(await row(container, 'g1')).toHaveTextContent('for a former employee');
    expect(await row(container, 'g2')).toHaveTextContent('for a removed extension');
  });

  it('says that what an extension was allowed counts while it is on', async () => {
    grants = [
      grant('g1', { scopeKind: 'extension', scopeId: 'ext-1', resourceId: 'shell' }),
      grant('g2', {
        scopeKind: 'extension',
        scopeId: 'ext-1',
        resourceId: 'network',
        permission: 'deny',
      }),
    ];
    const { container } = renderSection();
    await waitFor(async () =>
      expect(await row(container, 'g1')).toHaveTextContent('for Release Notes, while it is on'),
    );
    expect(await row(container, 'g2')).not.toHaveTextContent('while it is on');
  });

  it.each(['__proto__', 'constructor', 'toString'])(
    'shows a permission that a skill named %s as it is',
    async (resourceId) => {
      grants = [grant('g1', { scopeKind: 'extension', scopeId: 'ext-1', resourceId })];
      const { container } = renderSection();
      expect(await row(container, 'g1')).toHaveTextContent(resourceId);
      expect(
        within(await row(container, 'g1')).getByRole('button', { name: 'Remove' }),
      ).toBeVisible();
    },
  );

  it('removes a permission only on the second press', async () => {
    grants = [grant('g1', { resourceId: 'shell' })];
    const { container } = renderSection();
    const target = within(await row(container, 'g1'));
    fireEvent.click(target.getByRole('button', { name: 'Remove' }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(target.getByRole('button', { name: 'Remove permission' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('g1'));
    expect(await screen.findByText('No permissions set')).toBeVisible();
  });

  it('allows a folder chosen from disk, for the whole workspace', async () => {
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Browse' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Allow another folder')).toHaveValue('D:\\Work'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          scopeKind: 'company',
          resourceKind: 'path',
          resourceId: 'D:\\Work',
          permission: 'allow',
        }),
        expect.anything(),
      ),
    );
    await waitFor(() => expect(screen.getByLabelText('Allow another folder')).toHaveValue(''));
  });
});

describe('PermissionsSection after a change of workspace', () => {
  const folder = () => screen.findByLabelText('Allow another folder');
  const switchTo = (companyId: string) => act(() => useAppStore.setState({ companyId }));

  it('forgets the folder that was typed for the other one', async () => {
    renderSection();
    fireEvent.change(await folder(), { target: { value: 'C:\\Private' } });
    switchTo('co-2');
    expect(await folder()).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Allow' })).toBeDisabled();
  });

  it('ignores a folder that is chosen after the switch', async () => {
    let choose: (chosen: object) => void = () => undefined;
    selectDirectory.mockReturnValue(
      new Promise((resolve) => {
        choose = resolve;
      }),
    );
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Browse' }));
    await waitFor(() => expect(selectDirectory).toHaveBeenCalled());
    switchTo('co-2');
    await act(async () => choose({ canceled: false, folderPath: 'C:\\Private' }));
    expect(await folder()).toHaveValue('');
  });

  it('does not show the other one’s failure', async () => {
    change.mockRejectedValue(new Error('The database is locked.'));
    renderSection();
    fireEvent.click(await screen.findByRole('radio', { name: 'Safe' }));
    expect(await screen.findByText(/the database is locked/i)).toBeVisible();
    switchTo('co-2');
    await folder();
    expect(screen.queryByText(/the database is locked/i)).toBeNull();
  });
});

describe('PermissionsSection without permissions to show', () => {
  it('says that the first folder closes the others', async () => {
    renderSection();
    expect(await screen.findByLabelText('Allow another folder')).toHaveAccessibleDescription(
      /^The first folder you allow closes all others\./,
    );
  });

  it('says that employees always have a work folder of their own', async () => {
    renderSection();
    expect(await screen.findByLabelText('Allow another folder')).toHaveAccessibleDescription(
      /private work folder of their own/,
    );
  });

  it('asks for a workspace first', () => {
    useAppStore.setState({ companyId: null });
    renderSection();
    expect(screen.getByText(/select a workspace/i)).toBeVisible();
    expect(list).not.toHaveBeenCalled();
  });

  it('is busy while they load', () => {
    list.mockReturnValue(new Promise(() => undefined));
    const { container } = renderSection();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('says so when they could not be loaded, and tries again on request', async () => {
    list.mockRejectedValue(new Error('no such table'));
    renderSection();
    expect(await screen.findByText('Permissions could not be loaded')).toBeVisible();
    list.mockImplementation(async () => preset('safe'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0] as HTMLElement);
    expect(await screen.findByRole('radio', { name: 'Safe' })).toBeChecked();
  });
});
