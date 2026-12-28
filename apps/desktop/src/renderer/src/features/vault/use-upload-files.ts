import { useMutation } from '@tanstack/react-query';

import { useVaultUpload } from '@/hooks/use-vault.js';
import { errorMessage } from '@/lib/errors.js';
import { ipc } from '@/lib/ipc.js';

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/**
 * Asks for files and copies each into the vault. One bad file does not stop
 * the rest; the error names every file that was left out, and why.
 */
export function useUploadFiles(companyId: string) {
  const upload = useVaultUpload();
  return useMutation({
    mutationFn: async () => {
      const { canceled, filePaths } = await ipc.system.selectFiles({
        title: 'Add files to the vault',
      });
      if (canceled) return;
      const failures: string[] = [];
      for (const sourcePath of filePaths) {
        try {
          await upload.mutateAsync({ companyId, sourcePath });
        } catch (error) {
          failures.push(`${fileName(sourcePath)}: ${errorMessage(error)}`);
        }
      }
      if (failures.length > 0) {
        throw new Error(`Not added. ${failures.join(' ')}`);
      }
    },
  });
}
