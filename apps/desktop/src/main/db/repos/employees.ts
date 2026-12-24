/**
 * Employees repository — factory-pattern CRUD for the `employees` table.
 *
 * Cross-driver generic typing: same rationale as `companies.ts`. The repo
 * accepts both `BetterSQLite3Database<Schema>` at runtime and
 * `SQLJsDatabase<Schema>` under tests, via a generic
 * `BaseSQLiteDatabase<'sync', TRunResult, Schema>` parameter.
 *
 * `tools_allowed_json` and `tools_denied_json` are stored as JSON text.
 * Callers pass/receive plain string arrays at the `create` boundary;
 * read methods return the raw row shape so consumers that only need
 * scalar fields (status, name, title) can avoid the parse cost.
 */

import { and, eq, inArray, ne, notInArray, sql } from 'drizzle-orm';
import type { BaseSQLiteDatabase, SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { nanoid } from 'nanoid';

import type { Schema } from '../client.js';
import { turnRequests } from '../schema-turn-requests.js';
import {
  agentWakeupRequests,
  employeeRuntimeBindings,
  employees,
  orgEdges,
  projects,
  routines,
  scheduleItems,
  skillAssignments,
  ticketCheckouts,
  tickets,
} from '../schema.js';

export type EmployeeRow = typeof employees.$inferSelect;

/** Fired people keep their row, so history can name them, and leave every list. */
export const FIRED_STATUS = 'fired';

/** Nobody with one of these can be given work. */
export const GONE_STATUSES: readonly string[] = [FIRED_STATUS, 'archived'];

/** A project with one of these keeps its lead when they leave. */
export const FINISHED_PROJECT_STATUSES: readonly string[] = ['completed', 'archived'];

/**
 * For work that is taken up again: whoever the column names, or nobody once they
 * have left. `fire` lets them keep what was finished.
 */
export const unlessGone = (column: SQLiteColumn) =>
  sql`(SELECT ${employees.id} FROM ${employees} WHERE ${employees.id} = ${column} AND ${notInArray(employees.status, [...GONE_STATUSES])})`;

export interface ListEmployeesOptions {
  /** Also return people who were fired. Default false. */
  includeFired?: boolean;
}

export interface CreateEmployeeInput {
  companyId: string;
  rolePackId: string;
  roleId: string;
  roleMdSha: string;
  level: string;
  name: string;
  title: string;
  status?: string;
  modelPref?: string;
  providerPref?: string;
  toolsAllowed?: string[];
  toolsDenied?: string[];
  avatar?: string;
  /**
   * Framework-internal pseudo-employee flag. Defaults to `false`. The only
   * production caller that passes `true` is `ensureSystemAgent` — the hire
   * IPC handler rejects any request with `isSystem: true` before reaching
   * this layer.
   */
  isSystem?: boolean;
}

/**
 * Input for the `promote` repo method (Phase 5.6 M-C step d — restores
 * Cluster B per audit row 2.19). The handler resolves the new role spec
 * via the role-loader and projects the relevant fields onto this shape;
 * the repo stays pure SQL and does not import the role-loader.
 *
 * `name` is intentionally absent — promotes are role changes, not rename
 * operations. Callers that want to rename in the same UI flow issue a
 * follow-up `employees.update` call.
 *
 * `tools_allowed_json` / `tools_denied_json` are stored as JSON text;
 * the repo serializes the supplied string arrays the same way `create`
 * does, keeping the column-shape contract identical between hire and
 * promote.
 */
export interface PromoteEmployeeInput {
  /** The employee row id to mutate. Caller validates the row exists + is non-system before invoking. */
  employeeId: string;
  /** The role id from the role-pack catalog the employee is promoted into. */
  roleId: string;
  /** The level frontmatter value of the new role (e.g., 'management'). */
  level: string;
  /** The role-pack `name` frontmatter value, used as the employee's display title. */
  title: string;
  /** SHA-256 of the new role.md file contents (rotates on every role-pack edit). */
  roleMdSha: string;
  /** Tool-id allowlist from the new role's frontmatter. Persisted as JSON. */
  toolsAllowed: string[];
  /** Tool-id blocklist from the new role's frontmatter. Persisted as JSON. */
  toolsDenied: string[];
}

export interface UpdateEmployeeProfileInput {
  employeeId: string;
  name?: string;
  title?: string;
  modelPref?: string | null;
  providerPref?: string | null;
  avatar?: string | null;
}

type EmployeesDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

const isListed = ({ includeFired = false }: ListEmployeesOptions) =>
  includeFired ? undefined : ne(employees.status, FIRED_STATUS);

export function createEmployeesRepo<TRunResult>(db: EmployeesDb<TRunResult>) {
  return {
    /**
     * Insert a new employee linked to a company and return its id.
     * Throws if `companyId` does not reference an existing company
     * (enforced by the `PRAGMA foreign_keys = ON` pragma applied in
     * `createDb` / `makeTestDb`).
     */
    create(input: CreateEmployeeInput): string {
      const id = nanoid();
      db.insert(employees)
        .values({
          id,
          companyId: input.companyId,
          rolePackId: input.rolePackId,
          roleId: input.roleId,
          roleMdSha: input.roleMdSha,
          level: input.level,
          name: input.name,
          title: input.title,
          status: input.status ?? 'idle',
          modelPref: input.modelPref ?? null,
          providerPref: input.providerPref ?? null,
          toolsAllowedJson: JSON.stringify(input.toolsAllowed ?? []),
          toolsDeniedJson: JSON.stringify(input.toolsDenied ?? []),
          avatar: input.avatar ?? null,
          isSystem: input.isSystem ?? false,
          createdAt: Date.now(),
        })
        .run();
      return id;
    },

    /** Return the employee with a matching id, or null if none exists. */
    getById(id: string): EmployeeRow | null {
      const row = db.select().from(employees).where(eq(employees.id, id)).get();
      return row ?? null;
    },

    /**
     * Return every employee belonging to a given company — system employees
     * included. Callers that should NOT surface system employees (the
     * `employees.list` IPC handler, org-chart builder, NLU entity resolver)
     * must use `listVisibleByCompany` instead. Fired people are left out
     * unless asked for.
     */
    listByCompany(companyId: string, options: ListEmployeesOptions = {}): EmployeeRow[] {
      return db
        .select()
        .from(employees)
        .where(and(eq(employees.companyId, companyId), isListed(options)))
        .all();
    },

    /**
     * Return every non-system employee belonging to a given company. This is
     * the correct surface for anything user-facing — the hire dialog, org
     * chart, delegation pickers, entity resolver. System pseudo-employees
     * (e.g., the agentic-loop `system-agent`) are filtered out by the
     * `is_system = 0` predicate, backed by the partial index added in
     * migration 0010. Fired people are left out unless asked for.
     */
    listVisibleByCompany(companyId: string, options: ListEmployeesOptions = {}): EmployeeRow[] {
      return db
        .select()
        .from(employees)
        .where(
          and(eq(employees.companyId, companyId), eq(employees.isSystem, false), isListed(options)),
        )
        .all();
    },

    /**
     * Return the system employee for a company and roleId, or null if none
     * has been seeded yet. The `ensureSystemAgent` bootstrap calls this
     * before inserting, giving the per-company-per-role-id idempotency
     * guarantee without requiring a unique SQL constraint (which would
     * also need a migration on this mutable table).
     */
    findSystemByRoleId(companyId: string, roleId: string): EmployeeRow | null {
      const row = db
        .select()
        .from(employees)
        .where(
          and(
            eq(employees.companyId, companyId),
            eq(employees.roleId, roleId),
            eq(employees.isSystem, true),
          ),
        )
        .get();
      return row ?? null;
    },

    /**
     * Update the `status` field of a single employee. No-op when the id
     * does not exist — no error, no throw. Orchestrator call sites
     * should decide whether to validate presence beforehand via
     * `getById`.
     */
    updateStatus(id: string, status: string): void {
      db.update(employees).set({ status }).where(eq(employees.id, id)).run();
    },

    /**
     * Promote (or laterally re-role) an employee — atomic UPDATE that
     * swaps the role-bound columns in place: `roleId`, `level`, `title`,
     * `roleMdSha`, `toolsAllowedJson`, `toolsDeniedJson`. Phase 5.6 M-C
     * step d — restores Cluster B per audit row 2.19.
     *
     * Pure SQL — does NOT touch the org-edges table. If the level change
     * implies a different reporting line, the IPC handler issues a
     * follow-up `employees.setManager` call (or the renderer surfaces
     * the request via the manager-picker UI).
     *
     * No-op when the id does not exist — no error, no throw — to mirror
     * `updateStatus`. The IPC-layer caller is expected to `getById`
     * first and surface a 404-style error before reaching this layer.
     * The companion `promote` IPC handler (M-C step d) does exactly that.
     */
    promote(input: PromoteEmployeeInput): void {
      db.update(employees)
        .set({
          roleId: input.roleId,
          level: input.level,
          title: input.title,
          roleMdSha: input.roleMdSha,
          toolsAllowedJson: JSON.stringify(input.toolsAllowed),
          toolsDeniedJson: JSON.stringify(input.toolsDenied),
        })
        .where(eq(employees.id, input.employeeId))
        .run();
    },

    /**
     * Patch human-editable profile fields in place. Role-bound fields
     * still flow through `promote`; this method covers the editable
     * profile surface users expect after hiring a placeholder row.
     */
    updateProfile(input: UpdateEmployeeProfileInput): void {
      const set: Record<string, string | null> = {};
      if (input.name !== undefined) set.name = input.name;
      if (input.title !== undefined) set.title = input.title;
      if (input.modelPref !== undefined) set.modelPref = input.modelPref;
      if (input.providerPref !== undefined) set.providerPref = input.providerPref;
      if (input.avatar !== undefined) set.avatar = input.avatar;
      if (Object.keys(set).length === 0) return;
      db.update(employees).set(set).where(eq(employees.id, input.employeeId)).run();
    },

    /**
     * Fire an employee. The row stays, so finished work keeps its name; all
     * that is still ahead is handed back in the same transaction: open tickets,
     * projects, planned items and routines lose them, their reports move up to
     * their manager, and work waiting for them stops. No-op for an unknown id.
     */
    fire(id: string): void {
      const now = Date.now();
      db.transaction((tx) => {
        const manager = tx.select().from(orgEdges).where(eq(orgEdges.reportId, id)).get();
        if (manager) {
          tx.update(orgEdges)
            .set({ managerId: manager.managerId })
            .where(eq(orgEdges.managerId, id))
            .run();
          tx.delete(orgEdges).where(eq(orgEdges.reportId, id)).run();
        } else {
          tx.delete(orgEdges).where(eq(orgEdges.managerId, id)).run();
        }

        tx.update(tickets)
          .set({ assigneeId: null, updatedAt: now })
          .where(and(eq(tickets.assigneeId, id), ne(tickets.status, 'done')))
          .run();
        tx.update(projects)
          .set({ leadId: null, updatedAt: now })
          .where(
            and(
              eq(projects.leadId, id),
              notInArray(projects.status, [...FINISHED_PROJECT_STATUSES]),
            ),
          )
          .run();
        tx.update(scheduleItems)
          .set({ assigneeId: null, updatedAt: now })
          .where(and(eq(scheduleItems.assigneeId, id), eq(scheduleItems.status, 'scheduled')))
          .run();
        const terms = routines.workConfigJson;
        tx.update(routines)
          .set({
            workConfigJson: sql`json_set(${terms}, '$.assigneeId', NULL)`,
            updatedAt: now,
          })
          .where(
            sql`CASE WHEN json_valid(${terms}) THEN json_extract(${terms}, '$.assigneeId') END = ${id}`,
          )
          .run();

        tx.update(agentWakeupRequests)
          .set({ status: 'cancelled', completedAt: now, updatedAt: now })
          .where(
            and(
              eq(agentWakeupRequests.agentId, id),
              inArray(agentWakeupRequests.status, ['pending', 'processing']),
            ),
          )
          .run();
        tx.delete(turnRequests).where(eq(turnRequests.employeeId, id)).run();
        tx.update(ticketCheckouts)
          .set({
            status: 'released',
            releasedAt: now,
            releaseReason: 'the employee was fired',
            updatedAt: now,
          })
          .where(and(eq(ticketCheckouts.employeeId, id), eq(ticketCheckouts.status, 'active')))
          .run();
        tx.delete(employeeRuntimeBindings).where(eq(employeeRuntimeBindings.employeeId, id)).run();
        tx.delete(skillAssignments).where(eq(skillAssignments.employeeId, id)).run();

        tx.update(employees).set({ status: FIRED_STATUS }).where(eq(employees.id, id)).run();
      });
    },
  };
}

export type EmployeesRepo = ReturnType<typeof createEmployeesRepo>;
