/**
 * React Query hooks for the Providers settings (Phase 3 — M18).
 *
 * Hooks matching the provider IPC channels:
 * - useProviders — list all configured providers
 * - useAddProvider — register a new provider
 * - useUpdateProvider — update config / toggle / set API key
 * - useRemoveProvider — delete a provider
 * - useTestProviderConnection — test API key + connectivity
 * - useProviderModels — fetch provider model suggestions
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AddProviderRequest, UpdateProviderRequest } from '@team-x/shared-types';

import { ipc } from '@/lib/ipc.js';

export function useProviders() {
  return useQuery({
    queryKey: ['providers'],
    queryFn: () => ipc.providers.list(),
  });
}

export function useAddProvider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: AddProviderRequest) => ipc.providers.add(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['providers'] });
    },
  });
}

export function useUpdateProvider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: UpdateProviderRequest) => ipc.providers.update(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['providers'] });
      // Its default model may be one that the privacy tier blocks.
      qc.invalidateQueries({ queryKey: ['settings', 'privacy'] });
      // Search index says when its provider is switched off or gone.
      qc.invalidateQueries({ queryKey: ['rag-stats'] });
    },
  });
}

export function useRemoveProvider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (providerId: string) => ipc.providers.remove(providerId),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['providers'] });
      qc.invalidateQueries({ queryKey: ['rag-stats'] });
    },
  });
}

export function useTestProviderConnection() {
  return useMutation({
    mutationFn: (providerId: string) => ipc.providers.testConnection(providerId),
  });
}

export function useProviderModels(providerId: string, enabled = true) {
  return useQuery({
    queryKey: ['providers', 'models', providerId],
    queryFn: () => ipc.providers.listModels(providerId),
    enabled,
    staleTime: 30_000,
    retry: false,
  });
}
