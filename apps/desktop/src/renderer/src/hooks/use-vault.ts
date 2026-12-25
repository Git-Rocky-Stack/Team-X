import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ipc } from '@/lib/ipc.js';

export function useVaultFiles(companyId: string | null) {
  return useQuery({
    queryKey: ['vault', 'files', companyId],
    queryFn:
      companyId !== null && companyId.length > 0 ? () => ipc.vault.list(companyId) : skipToken,
  });
}

export function useVaultSearch(companyId: string | null, query: string) {
  return useQuery({
    queryKey: ['vault', 'search', companyId, query],
    queryFn:
      companyId !== null && companyId.length > 0 && query.trim().length > 0
        ? () => ipc.vault.search(companyId, query)
        : skipToken,
  });
}

export function useVaultStats(companyId: string | null) {
  return useQuery({
    queryKey: ['vault', 'stats', companyId],
    queryFn:
      companyId !== null && companyId.length > 0 ? () => ipc.vault.stats(companyId) : skipToken,
  });
}

export function useVaultUpload() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: { companyId: string; sourcePath: string; tags?: string[] }) =>
      ipc.vault.upload(req),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['vault', 'files', variables.companyId] });
      queryClient.invalidateQueries({ queryKey: ['vault', 'stats', variables.companyId] });
    },
  });
}

export function useVaultDelete() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fileId: string) => ipc.vault.delete(fileId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vault'] });
    },
  });
}

export function useVaultVerify() {
  return useMutation({
    mutationFn: (fileId: string) => ipc.vault.verify(fileId),
  });
}
