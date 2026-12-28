import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ipc } from '@/lib/ipc.js';

interface UseScheduleItemsOptions {
  from?: number;
  to?: number;
  includeDerived?: boolean;
}

export function useScheduleItems(companyId: string | null, options: UseScheduleItemsOptions = {}) {
  return useQuery({
    queryKey: [
      'schedule',
      companyId,
      options.from ?? null,
      options.to ?? null,
      options.includeDerived ?? true,
    ],
    queryFn:
      companyId !== null && companyId.length > 0
        ? () => ipc.schedule.list({ companyId, ...options })
        : skipToken,
  });
}

export function useCreateScheduleItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: Parameters<typeof ipc.schedule.create>[0]) => ipc.schedule.create(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule'] });
    },
  });
}

export function useUpdateScheduleItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: Parameters<typeof ipc.schedule.update>[0]) => ipc.schedule.update(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule'] });
    },
  });
}

export function useCompleteScheduleItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (scheduleItemId: string) => ipc.schedule.complete(scheduleItemId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule'] });
    },
  });
}

export function useDeleteScheduleItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (scheduleItemId: string) => ipc.schedule.delete(scheduleItemId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedule'] });
    },
  });
}
