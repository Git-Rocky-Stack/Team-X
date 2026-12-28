import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ipc } from '@/lib/ipc.js';

export function useGoals(companyId: string | null) {
  return useQuery({
    queryKey: ['goals', companyId],
    queryFn:
      companyId !== null && companyId.length > 0 ? () => ipc.goals.list(companyId) : skipToken,
  });
}

export function useGoalDetail(goalId: string | null) {
  return useQuery({
    queryKey: ['goal-detail', goalId],
    queryFn: goalId !== null && goalId.length > 0 ? () => ipc.goals.get(goalId) : skipToken,
  });
}

export function useCreateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: Parameters<typeof ipc.goals.create>[0]) => ipc.goals.create(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['goals'] });
    },
  });
}

export function useUpdateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: Parameters<typeof ipc.goals.update>[0]) => ipc.goals.update(req),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['goals'] });
      qc.invalidateQueries({ queryKey: ['goal-detail'] });
    },
  });
}

export function useDeleteGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (goalId: string) => ipc.goals.delete(goalId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['goals'] });
    },
  });
}
