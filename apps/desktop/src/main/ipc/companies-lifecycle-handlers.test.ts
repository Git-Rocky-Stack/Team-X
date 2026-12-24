import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCompaniesRepo } from '../db/repos/companies.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import { type IpcHandlerDeps, createIpcHandlers } from './handlers.js';

/** The workspace handlers over a real database, so row state is what the app would store. */
describe('workspace lifecycle handlers', () => {
  let ctx: TestDbHandle;
  let companies: ReturnType<typeof createCompaniesRepo>;
  const analyzer = { start: vi.fn(), stop: vi.fn(), restart: vi.fn() };
  const routines = { start: vi.fn(), stop: vi.fn() };
  const eventWindow = { clear: vi.fn() };
  const bus = { emit: vi.fn() };
  const orchestrator = { retryHeldTurns: vi.fn() };
  const vault = { moveWorkspaceFolder: vi.fn(), removeWorkspaceFolder: vi.fn() };
  const ensureSystemForCompany = vi.fn(() => ({
    agentEmployeeId: 'agent',
    copilotEmployeeId: 'copilot',
    agentCreated: false,
    copilotCreated: false,
  }));

  beforeEach(async () => {
    vi.resetAllMocks();
    ctx = await makeTestDb();
    companies = createCompaniesRepo(ctx.db);
  });
  afterEach(() => ctx.close());

  function handlers() {
    return createIpcHandlers({
      companiesRepo: companies,
      vaultService: vault,
      copilotAnalyzerService: analyzer,
      copilotEventWindow: eventWindow,
      routineService: routines,
      orchestrator,
      bus,
      ensureSystemForCompany,
    } as unknown as IpcHandlerDeps);
  }

  const statusOf = (id: string) => companies.getById(id)?.status;
  const settingsOf = (id: string) => JSON.parse(companies.getById(id)?.settingsJson ?? 'null');

  describe('companies.restore', () => {
    it('brings an archived workspace back and starts what archiving stopped', async () => {
      const companyId = companies.create({ name: 'Acme', slug: 'acme' });
      const api = handlers();
      await api.companiesArchive({ companyId });
      expect(statusOf(companyId)).toBe('archived');

      routines.start.mockImplementation((id: string) => expect(statusOf(id)).toBe('running'));
      await api.companiesRestore({ companyId });

      expect(statusOf(companyId)).toBe('running');
      expect(routines.start).toHaveBeenCalledWith(companyId);
      expect(analyzer.start).toHaveBeenCalledWith(companyId);
      expect(orchestrator.retryHeldTurns).toHaveBeenCalledOnce();
      expect(ensureSystemForCompany).toHaveBeenCalledWith(companyId);
      expect(bus.emit).toHaveBeenLastCalledWith({
        type: 'company.restored',
        companyId,
        actorId: 'rocky',
        actorKind: 'user',
        payload: { companyId, restoredAt: expect.any(Number) },
      });
    });

    it('leaves a workspace that is not archived alone', async () => {
      const companyId = companies.create({ name: 'Acme', slug: 'acme' });
      companies.setStatus(companyId, 'meeting');

      await handlers().companiesRestore({ companyId });

      expect(statusOf(companyId)).toBe('meeting');
      expect(analyzer.start).not.toHaveBeenCalled();
      expect(bus.emit).not.toHaveBeenCalled();
    });

    it('refuses a missing or unknown workspace', async () => {
      const api = handlers();
      await expect(api.companiesRestore({ companyId: '' })).rejects.toThrow(
        'companyId is required',
      );
      await expect(api.companiesRestore({ companyId: 'nope' })).rejects.toThrow('not found');
    });

    it('still restores when a background service fails to start', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const companyId = companies.create({ name: 'Acme', slug: 'acme' });
      companies.archive(companyId);
      analyzer.start.mockImplementation(() => {
        throw new Error('no model');
      });

      await handlers().companiesRestore({ companyId });

      expect(statusOf(companyId)).toBe('running');
      expect(bus.emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'company.restored' }));
    });

    it('keeps an archived workspace archived when a meeting in it ends', () => {
      const companyId = companies.create({ name: 'Acme', slug: 'acme' });
      companies.archive(companyId);

      companies.setStatus(companyId, 'running');

      expect(statusOf(companyId)).toBe('archived');
    });
  });

  describe('companies.update settings', () => {
    it('changes only the keys it is given and removes a key set to null', async () => {
      const companyId = companies.create({
        name: 'Acme',
        slug: 'acme',
        settings: { proactiveOptOut: true, theme: 'dark', defaultProviderId: 'openai' },
      });

      await handlers().companiesUpdate({
        companyId,
        settings: { theme: 'light', defaultProviderId: null },
      });

      expect(settingsOf(companyId)).toEqual({ proactiveOptOut: true, theme: 'light' });
    });

    it('treats a key sent as undefined as removed, as the settings form does', async () => {
      const companyId = companies.create({
        name: 'Acme',
        slug: 'acme',
        settings: { defaultProviderId: 'openai', mission: 'Ship' },
      });

      await handlers().companiesUpdate({ companyId, settings: { defaultProviderId: undefined } });

      expect(settingsOf(companyId)).toEqual({ mission: 'Ship' });
    });
  });

  describe('the workspace folder', () => {
    it('moves with the slug, before the row changes', async () => {
      const companyId = companies.create({ name: 'Acme', slug: 'acme' });
      vault.moveWorkspaceFolder.mockImplementation(async () => {
        expect(companies.getById(companyId)?.slug).toBe('acme');
      });

      await handlers().companiesUpdate({ companyId, slug: 'acme-two' });

      expect(vault.moveWorkspaceFolder).toHaveBeenCalledExactlyOnceWith('acme', 'acme-two');
      expect(companies.getById(companyId)?.slug).toBe('acme-two');
    });

    it('stays where it is when the slug does not change', async () => {
      const companyId = companies.create({ name: 'Acme', slug: 'acme' });
      await handlers().companiesUpdate({ companyId, name: 'Acme Two', slug: 'acme' });
      expect(vault.moveWorkspaceFolder).not.toHaveBeenCalled();
    });

    it('is not moved onto another workspace', async () => {
      const companyId = companies.create({ name: 'Acme', slug: 'acme' });
      companies.create({ name: 'Other', slug: 'other' });

      await expect(handlers().companiesUpdate({ companyId, slug: 'other' })).rejects.toThrow(
        'slug "other" is already in use',
      );
      expect(vault.moveWorkspaceFolder).not.toHaveBeenCalled();
    });

    it('moves back when the row cannot be written', async () => {
      const companyId = companies.create({ name: 'Acme', slug: 'acme' });
      vi.spyOn(companies, 'update').mockImplementation(() => {
        throw new Error('disk full');
      });

      await expect(handlers().companiesUpdate({ companyId, slug: 'acme-two' })).rejects.toThrow(
        'disk full',
      );
      expect(vault.moveWorkspaceFolder.mock.calls).toEqual([
        ['acme', 'acme-two'],
        ['acme-two', 'acme'],
      ]);
    });

    it('leaves the row alone when the folder cannot be moved', async () => {
      const companyId = companies.create({ name: 'Acme', slug: 'acme' });
      vault.moveWorkspaceFolder.mockRejectedValue(new Error('in use'));

      await expect(handlers().companiesUpdate({ companyId, slug: 'acme-two' })).rejects.toThrow();
      expect(companies.getById(companyId)?.slug).toBe('acme');
    });

    it('goes when the workspace is deleted, after the rows', async () => {
      const companyId = companies.create({ name: 'Acme', slug: 'acme' });
      vault.removeWorkspaceFolder.mockImplementation(async () => {
        expect(companies.getById(companyId)).toBeNull();
      });

      await handlers().companiesDelete({ companyId });

      expect(vault.removeWorkspaceFolder).toHaveBeenCalledExactlyOnceWith('acme');
    });
  });
});
