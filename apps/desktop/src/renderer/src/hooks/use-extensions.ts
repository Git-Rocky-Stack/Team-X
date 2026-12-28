import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChangeAuthorityGrantsRequest } from '@team-x/shared-types';

import { ipc } from '@/lib/ipc.js';
import { requireString } from '@/lib/required.js';

export function useInstalledExtensions(companyId: string | null) {
  return useQuery({
    queryKey: ['extensions', companyId],
    queryFn: () => ipc.extensions.list(requireString(companyId, 'companyId')),
    enabled: companyId !== null && companyId.length > 0,
  });
}

export function useAuthorityGrants(companyId: string | null, employeeId?: string | null) {
  return useQuery({
    queryKey: ['authority', companyId, employeeId ?? null],
    queryFn: () =>
      ipc.authority.list({
        companyId: requireString(companyId, 'companyId'),
        employeeId,
      }),
    enabled: companyId !== null && companyId.length > 0,
  });
}

export function useAuthorityRequests(
  companyId: string | null,
  status: 'pending' | 'approved' | 'denied' = 'pending',
) {
  return useQuery({
    queryKey: ['authority-requests', companyId, status],
    queryFn: () =>
      ipc.authority.listRequests({
        companyId: requireString(companyId, 'companyId'),
        status,
      }),
    enabled: companyId !== null && companyId.length > 0,
  });
}

export function useCreateAuthorityGrant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ipc.authority.create,
    onSuccess: (_result, req) => {
      qc.invalidateQueries({ queryKey: ['authority', req.companyId] });
      qc.invalidateQueries({ queryKey: ['authority-requests', req.companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
      qc.invalidateQueries({ queryKey: ['employees', req.companyId] });
      qc.invalidateQueries({ queryKey: ['effective-authority', req.companyId] });
    },
  });
}

/** Changes several permissions of a workspace at once. Settles when the new ones are on screen. */
export function useChangeAuthorityGrants(companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (change: Omit<ChangeAuthorityGrantsRequest, 'companyId'>) =>
      ipc.authority.change({ companyId, ...change }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['authority-requests', companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
      qc.invalidateQueries({ queryKey: ['employees', companyId] });
      qc.invalidateQueries({ queryKey: ['effective-authority', companyId] });
      return qc.invalidateQueries({ queryKey: ['authority', companyId] });
    },
  });
}

export function useDeleteAuthorityGrant(companyId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (grantId: string) => ipc.authority.delete(grantId),
    onSuccess: () => {
      if (!companyId) return;
      qc.invalidateQueries({ queryKey: ['authority', companyId] });
      qc.invalidateQueries({ queryKey: ['authority-requests', companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
      qc.invalidateQueries({ queryKey: ['effective-authority', companyId] });
    },
  });
}

export function useReviewAuthorityRequest(companyId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      companyId: requestCompanyId,
      requestId,
      decision,
      reason,
    }: {
      companyId: string;
      requestId: string;
      decision: 'approved' | 'denied';
      reason?: string;
    }) =>
      ipc.approvals.review({
        companyId: requestCompanyId,
        itemId: requestId,
        kind: 'authority-request',
        decision,
        rationale: reason,
      }),
    onSuccess: () => {
      if (!companyId) return;
      qc.invalidateQueries({ queryKey: ['authority', companyId] });
      qc.invalidateQueries({ queryKey: ['approvals', companyId] });
      qc.invalidateQueries({ queryKey: ['authority-requests', companyId] });
      qc.invalidateQueries({ queryKey: ['effective-authority', companyId] });
      qc.invalidateQueries({ queryKey: ['extensions', companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export function useMcpServers(companyId: string | null) {
  return useQuery({
    queryKey: ['mcp', companyId],
    queryFn: () => ipc.mcp.list(requireString(companyId, 'companyId')),
    enabled: companyId !== null && companyId.length > 0,
  });
}

export function useInstallLocalSkill(companyId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ipc.extensions.installLocalSkill,
    onSuccess: () => {
      if (!companyId) return;
      qc.invalidateQueries({ queryKey: ['extensions', companyId] });
      qc.invalidateQueries({ queryKey: ['authority-requests', companyId] });
      qc.invalidateQueries({ queryKey: ['approvals', companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export function useInstallGithubSkill(companyId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ipc.extensions.installGithubSkill,
    onSuccess: () => {
      if (!companyId) return;
      qc.invalidateQueries({ queryKey: ['extensions', companyId] });
      qc.invalidateQueries({ queryKey: ['authority-requests', companyId] });
      qc.invalidateQueries({ queryKey: ['approvals', companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

/** On or off for the whole workspace. Switching a new one on is its review. */
export function useToggleSkill(companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ extensionId, enabled }: { extensionId: string; enabled: boolean }) =>
      ipc.extensions.upsertSkillAssignment({ companyId, extensionId, employeeId: null, enabled }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['authority', companyId] });
      qc.invalidateQueries({ queryKey: ['effective-authority', companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
      return qc.invalidateQueries({ queryKey: ['extensions', companyId] });
    },
  });
}

export function useRemoveSkill(companyId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (extensionId: string) =>
      ipc.extensions.removeSkill({
        companyId: requireString(companyId, 'companyId'),
        extensionId,
      }),
    onSuccess: () => {
      if (!companyId) return;
      qc.invalidateQueries({ queryKey: ['extensions', companyId] });
      qc.invalidateQueries({ queryKey: ['authority', companyId] });
      qc.invalidateQueries({ queryKey: ['authority-requests', companyId] });
      qc.invalidateQueries({ queryKey: ['effective-authority', companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export function useMcpTemplates(companyId: string | null) {
  return useQuery({
    queryKey: ['mcp-templates', companyId],
    queryFn: () => ipc.mcp.listTemplates(requireString(companyId, 'companyId')),
    enabled: companyId !== null && companyId.length > 0,
  });
}

export function useAddMcpServer(companyId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ipc.mcp.addServer,
    onSuccess: () => {
      if (!companyId) return;
      qc.invalidateQueries({ queryKey: ['mcp', companyId] });
      qc.invalidateQueries({ queryKey: ['mcp-templates', companyId] });
      qc.invalidateQueries({ queryKey: ['extensions', companyId] });
      qc.invalidateQueries({ queryKey: ['authority', companyId] });
      qc.invalidateQueries({ queryKey: ['authority-requests', companyId] });
      qc.invalidateQueries({ queryKey: ['approvals', companyId] });
      qc.invalidateQueries({ queryKey: ['effective-authority', companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export function useInstallMcpTemplate(companyId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ipc.mcp.installTemplate,
    onSuccess: () => {
      if (!companyId) return;
      qc.invalidateQueries({ queryKey: ['mcp', companyId] });
      qc.invalidateQueries({ queryKey: ['mcp-templates', companyId] });
      qc.invalidateQueries({ queryKey: ['extensions', companyId] });
      qc.invalidateQueries({ queryKey: ['authority', companyId] });
      qc.invalidateQueries({ queryKey: ['authority-requests', companyId] });
      qc.invalidateQueries({ queryKey: ['approvals', companyId] });
      qc.invalidateQueries({ queryKey: ['effective-authority', companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export function useToggleMcpServer(companyId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ serverId, enabled }: { serverId: string; enabled: boolean }) =>
      ipc.mcp.toggle(serverId, enabled),
    onSuccess: () => {
      if (!companyId) return;
      qc.invalidateQueries({ queryKey: ['mcp', companyId] });
      qc.invalidateQueries({ queryKey: ['mcp-templates', companyId] });
      qc.invalidateQueries({ queryKey: ['extensions', companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export function useRemoveMcpServer(companyId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (serverId: string) => ipc.mcp.removeServer(serverId),
    onSuccess: () => {
      if (!companyId) return;
      qc.invalidateQueries({ queryKey: ['mcp', companyId] });
      qc.invalidateQueries({ queryKey: ['mcp-templates', companyId] });
      qc.invalidateQueries({ queryKey: ['extensions', companyId] });
      qc.invalidateQueries({ queryKey: ['authority', companyId] });
      qc.invalidateQueries({ queryKey: ['authority-requests', companyId] });
      qc.invalidateQueries({ queryKey: ['effective-authority', companyId] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export function useTestMcpConnection() {
  return useMutation({
    mutationFn: ipc.mcp.testConnection,
  });
}
