import type { Employee, OrgchartEdge } from '@team-x/shared-types';
import { useMemo } from 'react';

import { OrgChartNode } from './org-chart-node.js';

import { Plate } from '@/components/console/index.js';

interface OrgChartTreeProps {
  employees: Employee[];
  edges: OrgchartEdge[];
  rootIds: string[];
  onChat: (employeeId: string) => void;
  onProfile: (employee: Employee) => void;
  onPromote: (employee: Employee) => void;
  onFire: (employee: Employee) => void;
  onSetManager: (employeeId: string, managerId: string | null) => void;
}

export function OrgChartTree({
  employees,
  edges,
  rootIds,
  onChat,
  onProfile,
  onPromote,
  onFire,
  onSetManager,
}: OrgChartTreeProps) {
  const { employeeById, childrenByManager, managerByReport } = useMemo(() => {
    const employeeById = new Map<string, Employee>();
    for (const employee of employees) {
      employeeById.set(employee.id, employee);
    }

    const childrenByManager = new Map<string, Employee[]>();
    const managerByReport = new Map<string, string>();
    for (const edge of edges) {
      managerByReport.set(edge.reportId, edge.managerId);
      const report = employeeById.get(edge.reportId);
      if (!report) continue;
      const children = childrenByManager.get(edge.managerId) ?? [];
      children.push(report);
      childrenByManager.set(edge.managerId, children);
    }

    for (const children of childrenByManager.values()) {
      children.sort((a, b) => a.name.localeCompare(b.name));
    }

    return { employeeById, childrenByManager, managerByReport };
  }, [employees, edges]);

  function renderNode(employee: Employee): React.ReactNode {
    const children = childrenByManager.get(employee.id) ?? [];
    return (
      <OrgChartNode
        key={employee.id}
        employee={employee}
        childCount={children.length}
        managerId={managerByReport.get(employee.id) ?? null}
        managerOptions={employees}
        onChat={onChat}
        onProfile={onProfile}
        onPromote={onPromote}
        onFire={onFire}
        onSetManager={onSetManager}
      >
        {children.map((child) => renderNode(child))}
      </OrgChartNode>
    );
  }

  return (
    <Plate>
      <ul aria-label="Who reports to whom" className="glass p-2" data-org-chart-tree="">
        {rootIds.map((rootId) => {
          const employee = employeeById.get(rootId);
          if (!employee) return null;
          return renderNode(employee);
        })}
      </ul>
    </Plate>
  );
}
