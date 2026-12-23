import type { RoleOption } from '@/hooks/use-roles.js';
import { groupByLevel } from '@/lib/employee-labels.js';

/** The role catalog for a select, most senior band first. */
export function RoleOptions({ roles }: { roles: readonly RoleOption[] }) {
  return groupByLevel(roles).map((group) => (
    <optgroup key={group.label} label={group.label}>
      {group.members.map((role) => (
        <option key={role.id} value={role.id}>
          {role.name}
        </option>
      ))}
    </optgroup>
  ));
}
