import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { OrgchartGetResponse } from '@team-x/shared-types';

import { ipc } from '@/lib/ipc.js';

interface MutationContext {
  previousOrgChart?: OrgchartGetResponse;
}

/** The chart once someone has left: their reports answer to their manager. */
function withoutEmployee(chart: OrgchartGetResponse, employeeId: string): OrgchartGetResponse {
  const managerId = chart.edges.find((edge) => edge.reportId === employeeId)?.managerId;
  const reportIds = chart.edges
    .filter((edge) => edge.managerId === employeeId)
    .map((edge) => edge.reportId);
  return {
    ...chart,
    employees: chart.employees.filter((employee) => employee.id !== employeeId),
    edges: chart.edges
      .filter((edge) => edge.reportId !== employeeId)
      .map((edge) => (edge.managerId === employeeId && managerId ? { ...edge, managerId } : edge))
      .filter((edge) => edge.managerId !== employeeId),
    rootIds: [
      ...chart.rootIds.filter((rootId) => rootId !== employeeId),
      ...(managerId ? [] : reportIds),
    ],
  };
}

export function useFireEmployee(companyId: string) {
  const queryClient = useQueryClient();
  const queryKey = ['orgchart', companyId] as const;

  return useMutation<void, Error, string, MutationContext>({
    mutationFn: (employeeId: string) => ipc.employees.fire({ employeeId }),
    onMutate: async (employeeId) => {
      await queryClient.cancelQueries({ queryKey });
      const previousOrgChart = queryClient.getQueryData<OrgchartGetResponse>(queryKey);

      if (previousOrgChart) {
        queryClient.setQueryData(queryKey, withoutEmployee(previousOrgChart, employeeId));
      }

      return { previousOrgChart };
    },
    onError: (_error, _employeeId, context) => {
      if (context?.previousOrgChart) {
        queryClient.setQueryData(queryKey, context.previousOrgChart);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey });
      queryClient.invalidateQueries({ queryKey: ['employees', companyId] });
    },
  });
}
