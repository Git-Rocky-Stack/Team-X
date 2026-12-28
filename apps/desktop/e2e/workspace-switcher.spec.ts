/**
 * Phase 5.6 M-D pre-flight E2E.
 *
 * Exercises the step (a+b) multi-company surface that previously only
 * had source-string unit guards: boot, open the WorkspaceSwitcher,
 * create a second workspace through the live dialog, verify the new
 * workspace becomes active, then switch back to the seeded Strategia-X
 * workspace from the menu. Later M-D steps extend this spec over the
 * CompanySettings panel, HireDialog manager-select, Chat tab handoff, and
 * step-(g) company lifecycle audit assertions.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type ElectronApplication,
  type Page,
  _electron as electron,
  expect,
  test,
} from '@playwright/test';

import { getCiLaunchArgs } from './_launch-helpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const MAIN_ENTRY = resolve(__dirname, '../out/main/index.js');

test.describe.configure({ mode: 'serial' });

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

async function createWorkspace(window: Page, name: string): Promise<string> {
  const switcher = window.locator('[data-workspace-switcher-trigger]');
  await switcher.click();
  await window.locator('[data-workspace-switcher-action="create-company"]').click();
  const dialog = window.locator('[data-create-company-dialog]');
  await expect(dialog).toBeVisible();
  await window.locator('[data-create-company-field="name"]').fill(name);
  await window.locator('[data-create-company-field="slug"]').fill(slugify(name));
  await window.locator('[data-create-company-submit]').click();
  await expect(dialog).toBeHidden();
  await expect(switcher).toContainText(name);
  return window.evaluate(async (workspaceName) => {
    // biome-ignore lint/suspicious/noExplicitAny: Electron renderer window.teamx IPC bridge
    const companies = await (window as any).teamx.companies.list();
    const company = companies.find((c: { name: string }) => c.name === workspaceName);
    if (!company) throw new Error(`Created workspace not found: ${workspaceName}`);
    return company.id as string;
  }, name);
}

async function expectCompanyAuditEvents(
  window: Page,
  companyId: string,
  eventTypes: string[],
): Promise<void> {
  await expect
    .poll(async () =>
      window.evaluate(
        async ({ companyId, eventTypes }) => {
          // biome-ignore lint/suspicious/noExplicitAny: Electron renderer window.teamx IPC bridge
          const events = await (window as any).teamx.audit.list({
            companyId,
            eventTypes,
            limit: 25,
          });
          const seen = new Set(events.map((event: { eventType: string }) => event.eventType));
          return eventTypes.every((eventType) => seen.has(eventType));
        },
        { companyId, eventTypes },
      ),
    )
    .toBe(true);
}

test.describe('Team-X Phase 5.6 M-D workspace switcher', () => {
  let app: ElectronApplication;
  let window: Page;
  let userDataDir: string;

  test.beforeEach(async () => {
    userDataDir = mkdtempSync(join(tmpdir(), 'teamx-workspace-e2e-'));
    app = await electron.launch({
      args: [MAIN_ENTRY, `--user-data-dir=${userDataDir}`, ...getCiLaunchArgs()],
      env: {
        ...process.env,
        NODE_ENV: 'test',
      },
    });

    app.process().stdout?.on('data', (buf: Buffer) => {
      process.stdout.write(`[main] ${buf.toString()}`);
    });
    app.process().stderr?.on('data', (buf: Buffer) => {
      process.stderr.write(`[main!] ${buf.toString()}`);
    });

    window = await app.firstWindow();
    window.on('console', (msg) => {
      const text = msg.text();
      if (text.includes('Electron Security Warning')) return;
      console.log(`[renderer ${msg.type()}] ${text}`);
    });
    window.on('pageerror', (err) => {
      console.error('[renderer pageerror]', err.message);
    });

    await window.waitForLoadState('domcontentloaded');
    await expect(window.locator('[data-testid="app-brand-name"]')).toBeVisible();
  });

  test.afterEach(async () => {
    if (app) {
      let closedCleanly = false;
      const closePromise = app
        .close()
        .then(() => {
          closedCleanly = true;
        })
        .catch(() => {
          /* app may already be closed */
        });
      const timeoutPromise = new Promise<void>((resolve) => setTimeout(resolve, 5000));
      await Promise.race([closePromise, timeoutPromise]);
      if (!closedCleanly) {
        try {
          const proc = app.process();
          if (proc && proc.exitCode === null && !proc.killed) {
            proc.kill('SIGKILL');
          }
        } catch {
          /* process already disposed */
        }
      }
    }
    rmSync(userDataDir, { recursive: true, force: true });
  });

  test('creates a workspace and keeps the seeded workspace reachable', async () => {
    const log = (msg: string) => console.log(`[e2e:workspace] ${msg}`);
    const workspaceName = `E2E Workspace ${Date.now().toString(36)}`;
    const workspaceSlug = slugify(workspaceName);

    const switcher = window.locator('[data-workspace-switcher-trigger]');
    await expect(switcher).toBeVisible();
    await expect(switcher).toHaveAccessibleName(/Workspace switcher\. Active: Strategia-X/);
    log('workspace switcher mounted with Strategia-X active');

    await switcher.click();
    await expect(window.locator('[data-workspace-switcher-content]')).toBeVisible();
    await expect(
      window.locator('[data-workspace-switcher-item]').filter({ hasText: 'Strategia-X' }),
    ).toBeVisible();
    await window.locator('[data-workspace-switcher-action="create-company"]').click();
    log('Create workspace dialog opened from switcher');

    const dialog = window.locator('[data-create-company-dialog]');
    await expect(dialog).toBeVisible();
    await window.locator('[data-create-company-field="name"]').fill(workspaceName);
    await window.locator('[data-create-company-field="slug"]').fill(workspaceSlug);
    await window.locator('[data-create-company-theme="light"]').click();
    await window.locator('[data-create-company-submit]').click();
    log(`submitted workspace create form for ${workspaceName}`);

    await expect(dialog).toBeHidden();
    await expect(switcher).toHaveAccessibleName(
      new RegExp(`Workspace switcher\\. Active: ${workspaceName}`),
    );
    await expect(switcher).toContainText(workspaceName);
    log('new workspace became active in the switcher');

    const companies = await window.evaluate(async () => {
      // biome-ignore lint/suspicious/noExplicitAny: Electron renderer window.teamx IPC bridge
      const teamx = (window as any).teamx;
      return teamx.companies.list();
    });
    expect(companies.map((c: { name: string }) => c.name)).toEqual(
      expect.arrayContaining(['Strategia-X', workspaceName]),
    );
    log('companies.list contains both seeded and newly-created workspaces');

    await switcher.click();
    const strategiaItem = window
      .locator('[data-workspace-switcher-item]')
      .filter({ hasText: 'Strategia-X' });
    await expect(strategiaItem).toBeVisible();
    await strategiaItem.click();
    await expect(switcher).toHaveAccessibleName(/Workspace switcher\. Active: Strategia-X/);
    await expect(switcher).toContainText('Strategia-X');
    log('seeded Strategia-X workspace remains reachable via the switcher');
  });

  test('updates, archives, and deletes workspaces through CompanySettings', async () => {
    const log = (msg: string) => console.log(`[e2e:company-settings] ${msg}`);
    const suffix = Date.now().toString(36);
    const workspaceName = `Settings Workspace ${suffix}`;
    const renamedWorkspace = `Renamed Workspace ${suffix}`;
    const deleteWorkspace = `Delete Workspace ${suffix}`;
    const switcher = window.locator('[data-workspace-switcher-trigger]');

    const workspaceId = await createWorkspace(window, workspaceName);
    log('created settings target workspace');

    await switcher.click();
    await window.locator('[data-workspace-switcher-action="company-settings"]').click();
    const panel = window.locator('[data-company-settings-panel]');
    await expect(panel).toBeVisible();
    await window.locator('[data-company-settings-field="name"]').fill(renamedWorkspace);
    await window.locator('[data-company-settings-field="slug"]').fill(slugify(renamedWorkspace));
    await window.locator('[data-company-settings-save]').click();
    await expect
      .poll(async () => {
        // biome-ignore lint/suspicious/noExplicitAny: Electron renderer window.teamx IPC bridge
        const companies = await window.evaluate(async () => (window as any).teamx.companies.list());
        return companies.some((c: { name: string }) => c.name === renamedWorkspace);
      })
      .toBe(true);
    await window.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(switcher).toContainText(renamedWorkspace);
    log('rename persisted and switcher reflected the new name');

    await expectCompanyAuditEvents(window, workspaceId, ['company.created', 'company.updated']);
    log('audit log recorded company create and update events');

    await switcher.click();
    await window.locator('[data-workspace-switcher-action="company-settings"]').click();
    // Two presses: the first arms the key, the second archives.
    await window.locator('[data-company-settings-archive]').click();
    await window.getByRole('button', { name: 'Archive workspace' }).click();
    await expect(panel).toBeHidden();
    await expect(switcher).toContainText('Strategia-X');
    await switcher.click();
    const menu = window.locator('[data-workspace-switcher-content]');
    await expect(menu).toBeVisible();
    await expect(
      menu.locator('[data-workspace-switcher-item]').filter({ hasText: renamedWorkspace }),
    ).toHaveCount(0);
    await window.keyboard.press('Escape');
    // A press on the trigger while the menu is still closing is taken as a dismissal.
    await expect(menu).toBeHidden();
    const archivedStatus = await window.evaluate(async (name) => {
      // biome-ignore lint/suspicious/noExplicitAny: Electron renderer window.teamx IPC bridge
      const companies = await (window as any).teamx.companies.list();
      return companies.find((c: { name: string }) => c.name === name)?.status ?? null;
    }, renamedWorkspace);
    expect(archivedStatus).toBe('archived');
    await expectCompanyAuditEvents(window, workspaceId, [
      'company.created',
      'company.updated',
      'company.archived',
    ]);
    log('archive hid the workspace from the switcher and marked it archived');

    const deleteWorkspaceId = await createWorkspace(window, deleteWorkspace);
    await switcher.click();
    await window.locator('[data-workspace-switcher-action="company-settings"]').click();
    await window.getByText('Permanently delete this workspace').click();
    await window.locator('[data-company-settings-delete-confirm]').fill(deleteWorkspace);
    await window.locator('[data-company-settings-delete]').click();
    await expect(panel).toBeHidden();
    await expect(switcher).toContainText('Strategia-X');
    const stillExists = await window.evaluate(async (name) => {
      // biome-ignore lint/suspicious/noExplicitAny: Electron renderer window.teamx IPC bridge
      const companies = await (window as any).teamx.companies.list();
      return companies.some((c: { name: string }) => c.name === name);
    }, deleteWorkspace);
    expect(stillExists).toBe(false);
    // `companies.delete` intentionally sweeps prior rows for that company;
    // the post-delete audit proof is the snapshot-bearing company.deleted row.
    await expectCompanyAuditEvents(window, deleteWorkspaceId, ['company.deleted']);
    log('delete removed the workspace end-to-end');
  });

  test('hires with an optional manager and writes the org edge', async () => {
    const log = (msg: string) => console.log(`[e2e:hire-manager] ${msg}`);
    const hireName = `Managed Hire ${Date.now().toString(36)}`;
    const seeded = await window.evaluate(async () => {
      // biome-ignore lint/suspicious/noExplicitAny: Electron renderer window.teamx IPC bridge
      const teamx = (window as any).teamx;
      const companies = await teamx.companies.list();
      const companyId = companies.find((c: { name: string }) => c.name === 'Strategia-X').id;
      const employees = await teamx.employees.list(companyId);
      const ceo = employees.find(
        (employee: { roleId: string }) => employee.roleId === 'chief-executive-officer',
      );
      return { companyId, ceoId: ceo.id };
    });

    await window.getByRole('button', { name: /Hire/i }).first().click();
    // Roles are a radio group (the full catalog, grouped by level). The radio
    // itself is visually hidden, so pick it through its label.
    const hireDialog = window.getByRole('dialog', { name: /Hire employee/ });
    await hireDialog
      .locator('label')
      .filter({ has: window.locator('[data-hire-role="senior-fullstack-engineer"]') })
      .click();
    await expect(
      hireDialog.getByRole('radio', { name: 'Senior Fullstack Engineer' }),
    ).toBeChecked();
    await window.locator('#hire-name').fill(hireName);
    await window.locator('[data-hire-manager-select]').selectOption(seeded.ceoId);
    await window.getByRole('button', { name: 'Confirm Hire' }).click();
    await expect(window.getByRole('dialog', { name: /Hire employee/ })).toBeHidden({
      timeout: 15_000,
    });

    await expect
      .poll(async () =>
        window.evaluate(
          async ({ companyId, ceoId, hireName }) => {
            // biome-ignore lint/suspicious/noExplicitAny: Electron renderer window.teamx IPC bridge
            const teamx = (window as any).teamx;
            const org = await teamx.orgchart.get(companyId);
            const hire = org.employees.find(
              (employee: { name: string }) => employee.name === hireName,
            );
            if (!hire) return false;
            return org.edges.some(
              (edge: { managerId: string; reportId: string }) =>
                edge.managerId === ceoId && edge.reportId === hire.id,
            );
          },
          { companyId: seeded.companyId, ceoId: seeded.ceoId, hireName },
        ),
      )
      .toBe(true);
    log('manager select wrote the reporting edge');
  });

  test('opens the Chat tab and hands thread selection to the drawer', async () => {
    const log = (msg: string) => console.log(`[e2e:chat-tab] ${msg}`);
    const seeded = await window.evaluate(async () => {
      // biome-ignore lint/suspicious/noExplicitAny: Electron renderer window.teamx IPC bridge
      const teamx = (window as any).teamx;
      const companies = await teamx.companies.list();
      const companyId = companies.find((c: { name: string }) => c.name === 'Strategia-X').id;
      const employees = await teamx.employees.list(companyId);
      const ceo = employees.find(
        (employee: { roleId: string }) => employee.roleId === 'chief-executive-officer',
      );
      return { ceoName: ceo.name };
    });

    // Opening someone from the team list starts their conversation.
    await window.locator(`button[aria-label^="${seeded.ceoName}, "]`).click();
    await expect(window.locator('textarea[placeholder*="Message"]')).toBeEnabled();
    await window.keyboard.press('Escape');
    await expect(window.getByRole('dialog')).toBeHidden();

    await window.getByRole('button', { name: 'Chat', exact: true }).click();
    const chatView = window.locator('[data-chat-view]');
    await expect(chatView).toBeVisible();
    await expect(chatView.locator('[data-chat-view-roster]')).toBeVisible();
    log('Chat tab rendered the conversation list');

    await chatView.getByRole('button', { name: new RegExp(seeded.ceoName) }).click();
    const drawer = window.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('heading', { name: seeded.ceoName })).toBeVisible();
    await expect(window.locator('textarea[placeholder*="Message"]')).toBeVisible();
    log('thread selection opened the existing chat drawer');
  });
});
