/**
 * React Query hooks for the Settings tab (Phase 3 — M19, extended in Phase 5 — M31).
 *
 * Eight hooks matching the eight settings IPC channels:
 * - useRuntimeSettings / useSetRuntime
 * - usePrivacySettings / useSetPrivacy
 * - useConcurrencySettings / useSetConcurrency
 * - useAgenticSettings / useSetAgentic (M31)
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  SettingsSetAgenticRequest,
  SettingsSetConcurrencyRequest,
  SettingsSetCopilotRequest,
  SettingsSetCopilotWeightsRequest,
  SettingsSetExtensionsRequest,
  SettingsSetMemoryRequest,
  SettingsSetPlannerRequest,
  SettingsSetPrivacyRequest,
  SettingsSetRuntimeRequest,
} from '@team-x/shared-types';

import { ipc } from '@/lib/ipc.js';

export function useRuntimeSettings() {
  return useQuery({
    queryKey: ['settings', 'runtime'],
    queryFn: () => ipc.settings.getRuntime(),
  });
}

export function useSetRuntime() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: SettingsSetRuntimeRequest) => ipc.settings.setRuntime(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings', 'runtime'] });
    },
  });
}

export function usePrivacySettings() {
  return useQuery({
    queryKey: ['settings', 'privacy'],
    queryFn: () => ipc.settings.getPrivacy(),
  });
}

export function useSetPrivacy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: SettingsSetPrivacyRequest) => ipc.settings.setPrivacy(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings', 'privacy'] });
      qc.invalidateQueries({ queryKey: ['settings', 'runtime'] });
      // Search index says when the limit is in its way.
      qc.invalidateQueries({ queryKey: ['rag-stats'] });
    },
  });
}

export function useConcurrencySettings() {
  return useQuery({
    queryKey: ['settings', 'concurrency'],
    queryFn: () => ipc.settings.getConcurrency(),
  });
}

export function useSetConcurrency() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: SettingsSetConcurrencyRequest) => ipc.settings.setConcurrency(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings', 'concurrency'] });
      qc.invalidateQueries({ queryKey: ['settings', 'runtime'] });
    },
  });
}

export function useExtensionsSettings() {
  return useQuery({
    queryKey: ['settings', 'extensions'],
    queryFn: () => ipc.settings.getExtensions(),
  });
}

export function useSetExtensionsSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: SettingsSetExtensionsRequest) => ipc.settings.setExtensions(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings', 'extensions'] });
    },
  });
}

export function useMemorySettings() {
  return useQuery({
    queryKey: ['settings', 'memory'],
    queryFn: () => ipc.settings.getMemory(),
  });
}

export function useSetMemorySettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: SettingsSetMemoryRequest) => ipc.settings.setMemory(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings', 'memory'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Agentic loop settings (Phase 5 — M31)
// ---------------------------------------------------------------------------

export function useAgenticSettings() {
  return useQuery({
    queryKey: ['settings', 'agentic'],
    queryFn: () => ipc.settings.getAgentic(),
  });
}

export function useSetAgentic() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: SettingsSetAgenticRequest) => ipc.settings.setAgentic(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings', 'agentic'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Task planner settings (Phase 5 — M32)
// ---------------------------------------------------------------------------

export function usePlannerSettings() {
  return useQuery({
    queryKey: ['settings', 'planner'],
    queryFn: () => ipc.settings.getPlanner(),
  });
}

export function useSetPlanner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: SettingsSetPlannerRequest) => ipc.settings.setPlanner(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings', 'planner'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Copilot service settings (Phase 5 — M33)
// ---------------------------------------------------------------------------

export function useCopilotSettings() {
  return useQuery({
    queryKey: ['settings', 'copilot'],
    queryFn: () => ipc.settings.getCopilot(),
  });
}

export function useSetCopilot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: SettingsSetCopilotRequest) => ipc.settings.setCopilot(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings', 'copilot'] });
    },
  });
}

export function useCopilotWeights(companyId: string | null) {
  return useQuery({
    queryKey: ['settings', 'copilot-weights', companyId],
    queryFn: () => {
      if (!companyId) throw new Error('companyId is required to read copilot weights');
      return ipc.settings.getCopilotWeights({ companyId });
    },
    enabled: !!companyId,
  });
}

export function useSetCopilotWeights() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: SettingsSetCopilotWeightsRequest) => ipc.settings.setCopilotWeights(req),
    onSuccess: (_result, req) => {
      qc.invalidateQueries({ queryKey: ['settings', 'copilot-weights', req.companyId] });
    },
  });
}
