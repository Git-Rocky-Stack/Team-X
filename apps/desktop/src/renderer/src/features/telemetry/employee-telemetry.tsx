import type { Employee, TelemetryKindFilter } from '@team-x/shared-types';
import { useMemo, useState } from 'react';

import { Glass, Plate, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { useEveryEmployee } from '@/hooks/use-employees.js';
import { telemetryRequestKind, useEmployeeStats } from '@/hooks/use-telemetry.js';
import { formatSpend, unpricedNote } from '@/lib/cost.js';
import { formatCompact, formatDuration } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';

type SortKey = 'name' | 'totalRuns' | 'totalTokens' | 'avgLatencyMs' | 'spend' | 'totalToolCalls';
type SortDir = 'asc' | 'desc';

const COLUMNS: readonly { key: SortKey; label: string }[] = [
  { key: 'name', label: 'Employee' },
  { key: 'totalRuns', label: 'Runs' },
  { key: 'totalTokens', label: 'Tokens' },
  { key: 'avgLatencyMs', label: 'Latency' },
  { key: 'spend', label: 'Spend' },
  { key: 'totalToolCalls', label: 'Tools' },
];

function sortWords(key: SortKey, dir: SortDir): string {
  if (key === 'name') return dir === 'asc' ? 'A to Z' : 'Z to A';
  return dir === 'asc' ? 'lowest first' : 'highest first';
}

function rosterTitle(employee: Employee | undefined): string {
  if (!employee) return 'No longer on the roster';
  return employee.status === 'fired' ? `${employee.title}, fired` : employee.title;
}

interface EmployeeTelemetryProps {
  companyId: string;
  kindFilter: TelemetryKindFilter;
}

export function EmployeeTelemetry({ companyId, kindFilter }: EmployeeTelemetryProps) {
  const statsQuery = useEmployeeStats({ companyId, kind: telemetryRequestKind(kindFilter) });
  const employeeQuery = useEveryEmployee(companyId);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({
    key: 'totalRuns',
    dir: 'desc',
  });

  const rows = useMemo(() => {
    const roster = new Map(employeeQuery.data?.map((employee) => [employee.id, employee]));
    const named = (statsQuery.data ?? []).map((row) => {
      const employee = roster.get(row.employeeId);
      return {
        ...row,
        name: employee?.name ?? 'Former employee',
        title: rosterTitle(employee),
        spend: Number.parseFloat(row.costUsd),
      };
    });
    const direction = sort.dir === 'asc' ? 1 : -1;
    return named.sort((a, b) => {
      const order = sort.key === 'name' ? a.name.localeCompare(b.name) : a[sort.key] - b[sort.key];
      return order * direction;
    });
  }, [employeeQuery.data, sort, statsQuery.data]);

  /** The first press asks the usual question of a column: the biggest number, or A to Z. */
  function toggleSort(key: SortKey) {
    setSort((current) =>
      current.key === key
        ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'name' ? 'asc' : 'desc' },
    );
  }

  if (statsQuery.isLoading || employeeQuery.isLoading) {
    return (
      <div className="rack" data-telemetry-employees-state="loading">
        <ViewState state="loading" title="Loading employee telemetry" />
      </div>
    );
  }

  if (!statsQuery.data || !employeeQuery.data) {
    return (
      <div className="rack" data-telemetry-employees-state="error">
        <ViewState
          state="error"
          title="Employee telemetry could not load"
          description="The run history or the roster could not be read. Your data is not affected."
          action={
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                void statsQuery.refetch();
                void employeeQuery.refetch();
              }}
            >
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="rack" data-telemetry-employees-state="empty">
        <ViewState
          state="empty"
          title="No employee runs yet"
          description="Employees appear here once they finish their first run."
        />
      </div>
    );
  }

  const missing = unpricedNote(rows.reduce((sum, row) => sum + row.unpricedRuns, 0));
  const sortedBy = COLUMNS.find((column) => column.key === sort.key)?.label ?? '';

  return (
    <Plate
      title="By employee"
      note={`${sortedBy}, ${sortWords(sort.key, sort.dir)}`}
      data-telemetry-employees-state="ready"
    >
      <Glass className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              {COLUMNS.map((column) => {
                const sorted = column.key === sort.key;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    className={column.key === 'name' ? undefined : 'num'}
                    aria-sort={
                      sorted ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(column.key)}
                      className={cn(
                        'rounded-inset hover:text-foreground',
                        sorted && 'glow text-foreground',
                      )}
                    >
                      {column.label}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.employeeId}>
                <td className="whitespace-nowrap">
                  <span className="block">{row.name}</span>
                  <span className="block text-caption text-muted-foreground">{row.title}</span>
                </td>
                <td className="num">{row.totalRuns.toLocaleString()}</td>
                <td className="num">{formatCompact(row.totalTokens)}</td>
                <td className="num">{formatDuration(row.avgLatencyMs)}</td>
                <td className="num">{formatSpend(row.spend, row.unpricedRuns)}</td>
                <td className="num">{row.totalToolCalls.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Glass>
      {missing ? <p className="mt-4 text-body-sm text-hold">{missing}</p> : null}
    </Plate>
  );
}
