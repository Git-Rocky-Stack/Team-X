import type { AuthorityGrant } from '@team-x/shared-types';
import { and, eq, isNull } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { nanoid } from 'nanoid';

import type { Schema } from '../client.js';
import {
  authorityGrants,
  authorityRequests,
  employees,
  extensions,
  skillAssignments,
} from '../schema.js';

type ExtensionsDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

export type ExtensionRow = typeof extensions.$inferSelect;
export type SkillAssignmentRow = typeof skillAssignments.$inferSelect;
export type AuthorityGrantRow = Omit<
  typeof authorityGrants.$inferSelect,
  'scopeKind' | 'resourceKind' | 'permission'
> & {
  scopeKind: AuthorityGrant['scopeKind'];
  resourceKind: AuthorityGrant['resourceKind'];
  permission: AuthorityGrant['permission'];
};
export type AuthorityRequestRow = typeof authorityRequests.$inferSelect;

export interface CreateExtensionInput {
  companyId: string | null;
  kind: 'skill' | 'mcp';
  name: string;
  slug: string;
  sourceKind: 'local' | 'github' | 'url' | 'marketplace' | 'template';
  sourceRef: string;
  version?: string | null;
  updateChannel?: string | null;
  manifestJson?: string | null;
  requestedCapabilitiesJson?: string;
  requestedPathsJson?: string;
  enabled?: boolean;
  trustState?: 'trusted' | 'pending-review' | 'denied';
  runtimeRefId?: string | null;
}

export interface UpdateExtensionInput {
  companyId?: string | null;
  name?: string;
  slug?: string;
  sourceKind?: 'local' | 'github' | 'url' | 'marketplace' | 'template';
  sourceRef?: string;
  version?: string | null;
  updateChannel?: string | null;
  manifestJson?: string | null;
  requestedCapabilitiesJson?: string;
  requestedPathsJson?: string;
  enabled?: boolean;
  trustState?: 'trusted' | 'pending-review' | 'denied';
  runtimeRefId?: string | null;
}

export interface CreateSkillAssignmentInput {
  extensionId: string;
  companyId: string;
  employeeId?: string | null;
  enabled?: boolean;
  source: 'workspace-default' | 'employee-override';
}

export interface CreateAuthorityGrantInput {
  scopeKind: 'company' | 'employee' | 'extension';
  scopeId: string;
  resourceKind: 'capability' | 'path';
  resourceId: string;
  permission: 'allow' | 'deny' | 'prompt';
  metadataJson?: string | null;
}

export interface CreateAuthorityRequestInput {
  extensionId: string;
  employeeId?: string | null;
  resourceKind: 'capability' | 'path';
  resourceId: string;
  requestedPermission: 'allow' | 'deny' | 'prompt';
  status?: 'pending' | 'approved' | 'denied';
  reason?: string | null;
  reviewedAt?: number | null;
}

export interface ReviewAuthorityRequestInput {
  requestId: string;
  status: 'approved' | 'denied';
  reason?: string | null;
  reviewedAt?: number | null;
}

function listExtensionIdsForCompany<TRunResult>(
  db: ExtensionsDb<TRunResult>,
  companyId: string,
): Set<string> {
  const rows = db
    .select({ id: extensions.id })
    .from(extensions)
    .where(eq(extensions.companyId, companyId))
    .all()
    .concat(
      db.select({ id: extensions.id }).from(extensions).where(isNull(extensions.companyId)).all(),
    );
  return new Set(rows.map((row) => row.id));
}

function listEmployeeIdsForCompany<TRunResult>(
  db: ExtensionsDb<TRunResult>,
  companyId: string,
): Set<string> {
  return new Set(
    db
      .select({ id: employees.id })
      .from(employees)
      .where(eq(employees.companyId, companyId))
      .all()
      .map((row) => row.id),
  );
}

/**
 * Whether an employee uses a skill: their own assignment decides, then the one of the
 * workspace. Whether the skill is on at all is `enabled` and `trustState` of the extension.
 */
export function skillsAssignedTo(
  employeeId: string,
  assignments: readonly SkillAssignmentRow[],
): (extensionId: string) => boolean {
  const enabledFor = (id: string | null) =>
    new Map(
      assignments
        .filter((assignment) => assignment.employeeId === id)
        .map(({ extensionId, enabled }) => [extensionId, enabled]),
    );
  const own = enabledFor(employeeId);
  const workspace = enabledFor(null);
  return (extensionId) => own.get(extensionId) ?? workspace.get(extensionId) ?? false;
}

/** Whether an extension is on, and a person or the chosen mode has let it start. */
export function isInUse({
  enabled,
  trustState,
}: Pick<ExtensionRow, 'enabled' | 'trustState'>): boolean {
  return enabled && trustState === 'trusted';
}

export function createExtensionsRepo<TRunResult>(db: ExtensionsDb<TRunResult>) {
  return {
    create(input: CreateExtensionInput): string {
      const id = nanoid();
      const now = Date.now();
      db.insert(extensions)
        .values({
          id,
          companyId: input.companyId,
          kind: input.kind,
          name: input.name,
          slug: input.slug,
          sourceKind: input.sourceKind,
          sourceRef: input.sourceRef,
          version: input.version ?? null,
          updateChannel: input.updateChannel ?? null,
          manifestJson: input.manifestJson ?? null,
          requestedCapabilitiesJson: input.requestedCapabilitiesJson ?? '[]',
          requestedPathsJson: input.requestedPathsJson ?? '[]',
          enabled: input.enabled ?? true,
          trustState: input.trustState ?? 'pending-review',
          runtimeRefId: input.runtimeRefId ?? null,
          installedAt: now,
          updatedAt: now,
        })
        .run();
      return id;
    },

    getById(id: string): ExtensionRow | null {
      return db.select().from(extensions).where(eq(extensions.id, id)).get() ?? null;
    },

    findByRuntimeRefId(runtimeRefId: string): ExtensionRow | null {
      return (
        db.select().from(extensions).where(eq(extensions.runtimeRefId, runtimeRefId)).get() ?? null
      );
    },

    listByCompany(companyId: string): ExtensionRow[] {
      return db
        .select()
        .from(extensions)
        .where(eq(extensions.companyId, companyId))
        .all()
        .concat(db.select().from(extensions).where(isNull(extensions.companyId)).all())
        .sort((a, b) => b.installedAt - a.installedAt);
    },

    listSkillsByCompany(companyId: string): ExtensionRow[] {
      return db
        .select()
        .from(extensions)
        .where(eq(extensions.companyId, companyId))
        .all()
        .concat(db.select().from(extensions).where(isNull(extensions.companyId)).all())
        .filter((row) => row.kind === 'skill')
        .sort((a, b) => b.installedAt - a.installedAt);
    },

    updateEnabled(id: string, enabled: boolean): void {
      db.update(extensions)
        .set({ enabled, updatedAt: Date.now() })
        .where(eq(extensions.id, id))
        .run();
    },

    update(id: string, patch: UpdateExtensionInput): void {
      const next: Record<string, unknown> = {
        updatedAt: Date.now(),
      };
      if (patch.companyId !== undefined) next.companyId = patch.companyId;
      if (patch.name !== undefined) next.name = patch.name;
      if (patch.slug !== undefined) next.slug = patch.slug;
      if (patch.sourceKind !== undefined) next.sourceKind = patch.sourceKind;
      if (patch.sourceRef !== undefined) next.sourceRef = patch.sourceRef;
      if (patch.version !== undefined) next.version = patch.version;
      if (patch.updateChannel !== undefined) next.updateChannel = patch.updateChannel;
      if (patch.manifestJson !== undefined) next.manifestJson = patch.manifestJson;
      if (patch.requestedCapabilitiesJson !== undefined) {
        next.requestedCapabilitiesJson = patch.requestedCapabilitiesJson;
      }
      if (patch.requestedPathsJson !== undefined) {
        next.requestedPathsJson = patch.requestedPathsJson;
      }
      if (patch.enabled !== undefined) next.enabled = patch.enabled;
      if (patch.trustState !== undefined) next.trustState = patch.trustState;
      if (patch.runtimeRefId !== undefined) next.runtimeRefId = patch.runtimeRefId;

      db.update(extensions).set(next).where(eq(extensions.id, id)).run();
    },

    delete(id: string): void {
      db.delete(extensions).where(eq(extensions.id, id)).run();
    },
  };
}

export type ExtensionsRepo = ReturnType<typeof createExtensionsRepo>;

export function createSkillAssignmentsRepo<TRunResult>(db: ExtensionsDb<TRunResult>) {
  // Named so sibling calls resolve lexically instead of through the receiver:
  // `this.x()` breaks the moment a method is destructured or passed as a
  // callback, which is a trap this object literal has no reason to carry.
  const impl = {
    create(input: CreateSkillAssignmentInput): string {
      const id = nanoid();
      const now = Date.now();
      db.insert(skillAssignments)
        .values({
          id,
          extensionId: input.extensionId,
          companyId: input.companyId,
          employeeId: input.employeeId ?? null,
          enabled: input.enabled ?? true,
          source: input.source,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      return id;
    },

    listByCompany(companyId: string): SkillAssignmentRow[] {
      return db
        .select()
        .from(skillAssignments)
        .where(eq(skillAssignments.companyId, companyId))
        .all();
    },

    listByEmployee(companyId: string, employeeId: string): SkillAssignmentRow[] {
      return db
        .select()
        .from(skillAssignments)
        .where(
          and(
            eq(skillAssignments.companyId, companyId),
            eq(skillAssignments.employeeId, employeeId),
          ),
        )
        .all();
    },

    getByScope(
      companyId: string,
      extensionId: string,
      employeeId: string | null,
    ): SkillAssignmentRow | null {
      const base = db
        .select()
        .from(skillAssignments)
        .where(
          and(
            eq(skillAssignments.companyId, companyId),
            eq(skillAssignments.extensionId, extensionId),
            employeeId === null
              ? isNull(skillAssignments.employeeId)
              : eq(skillAssignments.employeeId, employeeId),
          ),
        )
        .get();
      return base ?? null;
    },

    upsert(input: CreateSkillAssignmentInput): string {
      const existing = impl.getByScope(
        input.companyId,
        input.extensionId,
        input.employeeId ?? null,
      );
      if (existing) {
        db.update(skillAssignments)
          .set({
            enabled: input.enabled ?? true,
            source: input.source,
            updatedAt: Date.now(),
          })
          .where(eq(skillAssignments.id, existing.id))
          .run();
        return existing.id;
      }
      return impl.create(input);
    },

    delete(id: string): void {
      db.delete(skillAssignments).where(eq(skillAssignments.id, id)).run();
    },
  };
  return impl;
}

export type SkillAssignmentsRepo = ReturnType<typeof createSkillAssignmentsRepo>;

export function createAuthorityRepo<TRunResult>(db: ExtensionsDb<TRunResult>) {
  function insertGrant(
    on: Pick<ExtensionsDb<TRunResult>, 'insert'>,
    input: CreateAuthorityGrantInput,
  ) {
    const now = Date.now();
    const row = {
      id: nanoid(),
      scopeKind: input.scopeKind,
      scopeId: input.scopeId,
      resourceKind: input.resourceKind,
      resourceId: input.resourceId,
      permission: input.permission,
      metadataJson: input.metadataJson ?? null,
      createdAt: now,
      updatedAt: now,
    };
    on.insert(authorityGrants).values(row).run();
    return row;
  }

  function toAuthorityGrantRow(row: typeof authorityGrants.$inferSelect): AuthorityGrantRow {
    return {
      ...row,
      scopeKind: row.scopeKind as AuthorityGrant['scopeKind'],
      resourceKind: row.resourceKind as AuthorityGrant['resourceKind'],
      permission: row.permission as AuthorityGrant['permission'],
    };
  }

  // Named so sibling calls resolve lexically instead of through the receiver:
  // `this.x()` breaks the moment a method is destructured or passed as a
  // callback, which is a trap this object literal has no reason to carry.
  const impl = {
    createGrant(input: CreateAuthorityGrantInput): string {
      return insertGrant(db, input).id;
    },

    /**
     * Takes grants away and adds others in one step: when a write fails, all of
     * the old ones still apply. Returns the rows that were really removed and
     * added; one that was gone, or there already, is in neither.
     */
    changeGrants({ remove, add }: { remove: string[]; add: CreateAuthorityGrantInput[] }): {
      removed: AuthorityGrantRow[];
      added: AuthorityGrantRow[];
    } {
      return db.transaction((tx) => {
        const removed = remove.flatMap((id) =>
          tx.delete(authorityGrants).where(eq(authorityGrants.id, id)).returning().all(),
        );
        const added = add.flatMap((input) => {
          const sameGrant = and(
            eq(authorityGrants.scopeKind, input.scopeKind),
            eq(authorityGrants.scopeId, input.scopeId),
            eq(authorityGrants.resourceKind, input.resourceKind),
            eq(authorityGrants.resourceId, input.resourceId),
            eq(authorityGrants.permission, input.permission),
          );
          return tx.select().from(authorityGrants).where(sameGrant).get()
            ? []
            : [insertGrant(tx, input)];
        });
        return {
          removed: removed.map(toAuthorityGrantRow),
          added: added.map(toAuthorityGrantRow),
        };
      });
    },

    getGrantById(id: string): AuthorityGrantRow | null {
      const row = db.select().from(authorityGrants).where(eq(authorityGrants.id, id)).get();
      return row ? toAuthorityGrantRow(row) : null;
    },

    listByCompany(companyId: string): AuthorityGrantRow[] {
      const employeeIds = listEmployeeIdsForCompany(db, companyId);
      const extensionIds = listExtensionIdsForCompany(db, companyId);
      return db
        .select()
        .from(authorityGrants)
        .all()
        .map(toAuthorityGrantRow)
        .filter((row) => {
          if (row.scopeKind === 'company') return row.scopeId === companyId;
          if (row.scopeKind === 'employee') return employeeIds.has(row.scopeId);
          if (row.scopeKind === 'extension') return extensionIds.has(row.scopeId);
          return false;
        });
    },

    /**
     * The grants that count for one employee. What an extension was allowed counts only while
     * they use it. What it must not do always counts.
     */
    listForEmployee(companyId: string, employeeId: string): AuthorityGrantRow[] {
      const extensionIds = listExtensionIdsForCompany(db, companyId);
      const isAssigned = skillsAssignedTo(
        employeeId,
        db.select().from(skillAssignments).where(eq(skillAssignments.companyId, companyId)).all(),
      );
      const inUse = new Set(
        db
          .select()
          .from(extensions)
          .all()
          .filter((row) => isInUse(row) && (row.kind !== 'skill' || isAssigned(row.id)))
          .map((row) => row.id),
      );
      return db
        .select()
        .from(authorityGrants)
        .all()
        .map(toAuthorityGrantRow)
        .filter((row) => {
          if (row.scopeKind === 'company') return row.scopeId === companyId;
          if (row.scopeKind === 'employee') return row.scopeId === employeeId;
          if (row.scopeKind === 'extension') {
            return (
              extensionIds.has(row.scopeId) &&
              (row.permission !== 'allow' || inUse.has(row.scopeId))
            );
          }
          return false;
        });
    },

    deleteGrant(id: string): void {
      db.delete(authorityGrants).where(eq(authorityGrants.id, id)).run();
    },

    deleteGrantsByScope(scopeKind: 'company' | 'employee' | 'extension', scopeId: string): void {
      db.delete(authorityGrants)
        .where(and(eq(authorityGrants.scopeKind, scopeKind), eq(authorityGrants.scopeId, scopeId)))
        .run();
    },

    createRequest(input: CreateAuthorityRequestInput): string {
      const id = nanoid();
      db.insert(authorityRequests)
        .values({
          id,
          extensionId: input.extensionId,
          employeeId: input.employeeId ?? null,
          resourceKind: input.resourceKind,
          resourceId: input.resourceId,
          requestedPermission: input.requestedPermission,
          status: input.status ?? 'pending',
          reason: input.reason ?? null,
          createdAt: Date.now(),
          reviewedAt: input.reviewedAt ?? null,
        })
        .run();
      return id;
    },

    getRequestById(id: string): AuthorityRequestRow | null {
      return db.select().from(authorityRequests).where(eq(authorityRequests.id, id)).get() ?? null;
    },

    listRequestsByCompany(
      companyId: string,
      status?: 'pending' | 'approved' | 'denied',
    ): AuthorityRequestRow[] {
      const employeeIds = listEmployeeIdsForCompany(db, companyId);
      const extensionIds = listExtensionIdsForCompany(db, companyId);
      return db
        .select()
        .from(authorityRequests)
        .all()
        .filter((row) => {
          if (status && row.status !== status) return false;
          if (employeeIds.has(row.employeeId ?? '')) return true;
          return extensionIds.has(row.extensionId);
        })
        .sort((a, b) => b.createdAt - a.createdAt);
    },

    listPendingByCompany(companyId: string): AuthorityRequestRow[] {
      return impl.listRequestsByCompany(companyId, 'pending');
    },

    /**
     * Records the approval and gives the permission in one step, so there is never one
     * without the other. Returns the id of the grant.
     */
    approveRequest(
      review: Omit<ReviewAuthorityRequestInput, 'status'>,
      grant: CreateAuthorityGrantInput,
    ): string {
      return db.transaction((tx) => {
        tx.update(authorityRequests)
          .set({
            status: 'approved',
            reason: review.reason ?? null,
            reviewedAt: review.reviewedAt ?? Date.now(),
          })
          .where(eq(authorityRequests.id, review.requestId))
          .run();
        return insertGrant(tx, grant).id;
      });
    },

    reviewRequest(input: ReviewAuthorityRequestInput): void {
      db.update(authorityRequests)
        .set({
          status: input.status,
          reason: input.reason ?? null,
          reviewedAt: input.reviewedAt ?? Date.now(),
        })
        .where(eq(authorityRequests.id, input.requestId))
        .run();
    },
  };
  return impl;
}

export type AuthorityRepo = ReturnType<typeof createAuthorityRepo>;
