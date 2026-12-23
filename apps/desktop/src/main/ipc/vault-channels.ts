/** Mounts the vault's request channels on `ipcMain` for `register.ts`. */
import type { IpcMain } from 'electron';

import type { IpcHandlers } from './handlers.js';

/** Every channel this registrar mounts, for `unregisterIpc()` to tear down. */
export const VAULT_CHANNELS = [
  'vault.upload',
  'vault.download',
  'vault.reveal',
  'vault.list',
  'vault.search',
  'vault.delete',
  'vault.verify',
  'vault.stats',
] as const;

export function registerVaultChannels(ipcMain: IpcMain, handlers: IpcHandlers): void {
  ipcMain.handle(
    'vault.upload',
    async (_event, request: { companyId: string; sourcePath: string; tags?: string[] }) => {
      return handlers.vaultUpload(request);
    },
  );

  ipcMain.handle('vault.download', async (_event, request: { fileId: string }) => {
    return handlers.vaultDownload(request);
  });

  ipcMain.handle('vault.reveal', async (_event, request: { fileId: string }) => {
    return handlers.vaultReveal(request);
  });

  ipcMain.handle('vault.list', async (_event, request: { companyId: string }) => {
    return handlers.vaultList(request);
  });

  ipcMain.handle('vault.search', async (_event, request: { companyId: string; query: string }) => {
    return handlers.vaultSearch(request);
  });

  ipcMain.handle('vault.delete', async (_event, request: { fileId: string }) => {
    return handlers.vaultDelete(request);
  });

  ipcMain.handle('vault.verify', async (_event, request: { fileId: string }) => {
    return handlers.vaultVerify(request);
  });

  ipcMain.handle('vault.stats', async (_event, request: { companyId: string }) => {
    return handlers.vaultStats(request);
  });
}
