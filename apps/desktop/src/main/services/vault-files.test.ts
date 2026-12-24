/** The vault against a real database and a real folder: what is left on disk and in the tables. */
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCompaniesRepo } from '../db/repos/companies.js';
import { createTicketAttachmentsRepo } from '../db/repos/ticket-attachments.js';
import { createTicketsRepo } from '../db/repos/tickets.js';
import { createVaultRepo } from '../db/repos/vault.js';
import { type TestDbHandle, makeTestDb } from '../db/test-helpers.js';

import { createVaultService } from './vault.js';

describe('vault files', () => {
  let ctx: TestDbHandle;
  let root: string;
  let basePath: string;
  let companyId: string;
  let vaultRepo: ReturnType<typeof createVaultRepo>;
  let service: ReturnType<typeof createVaultService>;

  beforeEach(async () => {
    ctx = await makeTestDb();
    root = await mkdtemp(join(tmpdir(), 'vault-files-'));
    basePath = join(root, 'companies');
    const companies = createCompaniesRepo(ctx.db);
    companyId = companies.create({ name: 'Acme', slug: 'acme' });
    vaultRepo = createVaultRepo(ctx.db);
    service = createVaultService({
      vaultRepo,
      companiesBasePath: basePath,
      getCompanySlug: (id) => companies.getById(id)?.slug ?? null,
    });
  });
  afterEach(async () => {
    ctx.close();
    await rm(root, { recursive: true, force: true });
  });

  async function upload(name: string, text: string, folder = 'in'): Promise<string> {
    const source = join(root, folder, name);
    await mkdir(join(root, folder), { recursive: true });
    await writeFile(source, text);
    return service.store(companyId, source, 'rocky');
  }

  const pathOf = (fileId: string) =>
    join(basePath, 'acme', 'vault', vaultRepo.getById(fileId)?.vaultPath ?? 'gone');

  describe('a path from another system', () => {
    it('is stored the same way everywhere', async () => {
      const fileId = await upload('brief.md', 'hello');
      expect(vaultRepo.getById(fileId)?.vaultPath).toMatch(/^[0-9a-f]{2}\/[0-9a-f]{8}_brief\.md$/);
    });

    it.each(['/', '\\'])('is found when it was stored with %s', async (separator) => {
      const fileId = await upload('brief.md', 'hello');
      const stored = vaultRepo.getById(fileId)?.vaultPath.replace(/[\\/]/g, separator);
      ctx.db.run(sql`update file_vault set vault_path = ${stored}`);

      const { absolutePath } = await service.retrieve(fileId);
      expect(await readFile(absolutePath, 'utf-8')).toBe('hello');
      expect(await service.verify(fileId)).toMatchObject({ ok: true });

      // A second upload shares the file, and must keep it when the first goes.
      const second = await upload('brief.md', 'hello');
      await service.remove(fileId);
      await expect(service.verify(second)).resolves.toMatchObject({ ok: true });
      await service.remove(second);
      expect(existsSync(absolutePath)).toBe(false);
    });
  });

  describe('remove', () => {
    it('removes a file that is attached to a ticket, and the attachment with it', async () => {
      const attachments = createTicketAttachmentsRepo(ctx.db);
      const ticketId = createTicketsRepo(ctx.db).create({
        companyId,
        title: 'Read the brief',
        reporterId: 'rocky',
        reporterKind: 'user',
      });
      const fileId = await upload('brief.md', 'hello');
      attachments.attach(ticketId, fileId, 'rocky');
      const onDisk = pathOf(fileId);

      await service.remove(fileId);

      expect(vaultRepo.getById(fileId)).toBeNull();
      expect(attachments.listByTicket(ticketId)).toEqual([]);
      expect(existsSync(onDisk)).toBe(false);
    });

    it('keeps the file on disk when its row cannot be deleted', async () => {
      const fileId = await upload('brief.md', 'hello');
      vi.spyOn(vaultRepo, 'delete').mockImplementation(() => {
        throw new Error('database is locked');
      });

      await expect(service.remove(fileId)).rejects.toThrow('database is locked');

      expect(existsSync(pathOf(fileId))).toBe(true);
    });

    it.each([
      ['the same name', 'brief.md'],
      ['a name in other letter case', 'BRIEF.md'],
    ])('keeps the file while a second upload with %s still uses it', async (_label, second) => {
      const first = await upload('brief.md', 'hello');
      const copy = await upload(second, 'hello', 'again');

      await service.remove(first);
      const { absolutePath } = await service.retrieve(copy);
      expect(await readFile(absolutePath, 'utf-8')).toBe('hello');

      await service.remove(copy);
      expect(existsSync(absolutePath)).toBe(false);
    });
  });

  describe('moveWorkspaceFolder', () => {
    it('takes every file along', async () => {
      const fileId = await upload('brief.md', 'hello');
      const { vaultPath } = vaultRepo.getById(fileId) ?? { vaultPath: '' };

      await service.moveWorkspaceFolder('acme', 'acme-two');

      expect(existsSync(join(basePath, 'acme'))).toBe(false);
      expect(await readFile(join(basePath, 'acme-two', 'vault', vaultPath), 'utf-8')).toBe('hello');
    });

    it('has nothing to do for a workspace without files', async () => {
      await expect(service.moveWorkspaceFolder('acme', 'acme-two')).resolves.toBeUndefined();
    });

    it('refuses a folder that is already there and leaves both alone', async () => {
      const fileId = await upload('brief.md', 'hello');
      await mkdir(join(basePath, 'taken'), { recursive: true });

      await expect(service.moveWorkspaceFolder('acme', 'taken')).rejects.toThrow(
        'A folder named "taken" is already there',
      );
      expect(existsSync(pathOf(fileId))).toBe(true);
    });
  });

  describe('removeWorkspaceFolder', () => {
    it('deletes that workspace and no other', async () => {
      await upload('brief.md', 'hello');
      await mkdir(join(basePath, 'other'), { recursive: true });

      await service.removeWorkspaceFolder('acme');

      expect(existsSync(join(basePath, 'acme'))).toBe(false);
      expect(existsSync(join(basePath, 'other'))).toBe(true);
    });

    it.each(['', '.', '..', '../elsewhere', 'other/vault'])(
      'refuses "%s", which is not one workspace folder',
      async (slug) => {
        await mkdir(join(basePath, 'other', 'vault'), { recursive: true });
        await expect(service.removeWorkspaceFolder(slug)).rejects.toThrow('vault boundary');
        expect(existsSync(join(basePath, 'other', 'vault'))).toBe(true);
      },
    );
  });
});
