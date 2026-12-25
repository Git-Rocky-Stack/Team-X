/** The vault against a real database and a real folder: what is left on disk and in the tables. */
import { existsSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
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

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, copyFile: vi.fn(actual.copyFile), realpath: vi.fn(actual.realpath) };
});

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
    vi.mocked(copyFile).mockReset();
    vi.mocked(realpath).mockReset();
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

  describe('a file that was added before', () => {
    const contentOf = (fileId: string) => readFile(pathOf(fileId), 'utf-8');

    it('keeps its edits when the original is uploaded again', async () => {
      const first = await upload('brief.md', 'hello');
      await writeFile(pathOf(first), 'edited in the vault');

      const second = await upload('brief.md', 'hello', 'again');

      expect(await contentOf(first)).toBe('edited in the vault');
      expect(await contentOf(second)).toBe('hello');
      expect(await service.verify(second)).toMatchObject({ ok: true });
      // A third finds the second, and needs no file of its own.
      const third = await upload('brief.md', 'hello', 'once more');
      expect(pathOf(third)).toBe(pathOf(second));

      await service.remove(second);
      await service.remove(third);
      expect(existsSync(pathOf(first))).toBe(true);
      expect(await contentOf(first)).toBe('edited in the vault');
    });

    it('is left alone by a source that is saved while it is being uploaded', async () => {
      const first = await upload('brief.md', 'hello');
      const { copyFile: actual } =
        await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
      vi.mocked(copyFile).mockImplementationOnce(async (from, to, mode) => {
        await writeFile(String(from), 'hello, saved again');
        await actual(from, to, mode);
      });

      const second = await upload('brief.md', 'hello', 'again');

      expect(await contentOf(first)).toBe('hello');
      expect(await contentOf(second)).toBe('hello, saved again');
      for (const fileId of [first, second]) {
        expect(await service.verify(fileId)).toMatchObject({ ok: true });
      }
      expect(vaultRepo.getById(second)).toMatchObject({
        sizeBytes: 'hello, saved again'.length,
        extractedText: 'hello, saved again',
      });
    });

    it('is all that is left when an upload fails', async () => {
      const first = await upload('brief.md', 'hello');
      const before = await readdir(join(basePath, 'acme', 'vault'), { recursive: true });
      vi.mocked(copyFile).mockImplementationOnce(async (_from, to) => {
        await writeFile(String(to), 'the first ha');
        throw new Error('ENOSPC: no space left on device');
      });

      await expect(upload('brief.md', 'hello', 'again')).rejects.toThrow('ENOSPC');

      expect(await contentOf(first)).toBe('hello');
      expect(await readdir(join(basePath, 'acme', 'vault'), { recursive: true })).toEqual(before);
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
      ['a name in other letter case beyond ASCII', 'BRÌEF.md', 'brìef.md'],
      ['a name whose accents are stored differently', 'BRI\u0300EF.md', 'BRÌEF.md'],
    ])(
      'keeps the file while a second upload with %s still uses it',
      async (_label, second, name = 'brief.md') => {
        const first = await upload(name, 'hello');
        const copy = await upload(second, 'hello', 'again');
        const paths = [pathOf(first), pathOf(copy)];

        await service.remove(first);
        const { absolutePath } = await service.retrieve(copy);
        expect(await readFile(absolutePath, 'utf-8')).toBe('hello');

        await service.remove(copy);
        expect(paths.filter((path) => existsSync(path))).toEqual([]);
      },
    );

    it('leaves the file to an identical one that is being uploaded', async () => {
      const first = await upload('brief.md', 'hello');
      const shared = pathOf(first);
      let removal: Promise<void> | undefined;
      const { realpath: actual } =
        await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
      // The upload looks at the file that is there, and has no row of its own yet.
      vi.mocked(realpath).mockImplementation(async (file) => {
        if (String(file) === shared && !removal) {
          removal = service.remove(first);
          // Long enough for the removal to reach the file, if nothing holds it back.
          await vi
            .waitFor(() => expect(existsSync(shared)).toBe(false), { timeout: 200 })
            .catch(() => undefined);
        }
        return actual(file);
      });

      const second = await upload('brief.md', 'hello');
      expect(removal).toBeDefined();
      await removal;

      expect(vaultRepo.getById(first)).toBeNull();
      await expect(service.verify(second)).resolves.toMatchObject({ ok: true });
      await service.remove(second);
      expect(existsSync(pathOf(second))).toBe(false);
    });

    it('keeps the file of another upload that was edited in the vault since', async () => {
      const first = await upload('été.md', 'hello');
      const copy = await upload('ÉTÉ.md', 'hello', 'again');
      await writeFile(pathOf(copy), 'edited');

      await service.remove(first);

      expect(await readFile(pathOf(copy), 'utf-8')).toBe('edited');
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
