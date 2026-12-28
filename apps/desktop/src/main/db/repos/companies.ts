/**
 * Companies repository — factory-pattern CRUD for the `companies` table.
 *
 * The repo is typed over a generic `BaseSQLiteDatabase<'sync', TRunResult, Schema>`
 * so the same factory accepts both:
 *
 *   - `BetterSQLite3Database<Schema>` returned by `getDb()` at runtime, and
 *   - `SQLJsDatabase<Schema>` returned by `makeTestDb()` under Vitest.
 *
 * This lets us unit-test the repo with real SQL against an in-memory sql.js
 * database without having to load the Electron-ABI better-sqlite3 binding.
 * See `test-helpers.ts` for the rationale.
 *
 * Settings are serialized to a JSON text column. Callers pass/receive
 * plain objects at the repo boundary for `create`, but all read methods
 * return the raw row shape so consumers can parse `settingsJson` lazily
 * and decide their own schema validation strategy. Stricter typed
 * accessors land in later tasks alongside the first consumers.
 */

import { SAFE_LEVEL_GRANTS } from '@team-x/shared-types';
import { and, eq, inArray, ne, or } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { nanoid } from 'nanoid';

import type { Schema } from '../client.js';
import {
  events,
  authorityGrants,
  commandHistory,
  companies,
  copilotInsights,
  embeddings,
  employees,
  fileVault,
  goals,
  knowledgeEdges,
  knowledgeNodes,
  mcpServers,
  meetings,
  memoryFacts,
  memorySummaries,
  messages,
  pendingDelegations,
  projectTickets,
  projects,
  runs,
  threadMembers,
  threads,
  ticketAttachments,
  tickets,
  toolCalls,
} from '../schema.js';

export type CompanyRow = typeof companies.$inferSelect;

export interface CreateCompanyInput {
  name: string;
  slug: string;
  settings?: Record<string, unknown>;
  icon?: string;
  theme?: string;
  workspaceOriginId?: string;
  companyOriginId?: string;
}

/**
 * Patch shape for `update()`. Every field is optional — only the keys
 * present in the patch get written. Passing an empty patch is a no-op
 * at the SQL layer (the repo returns without issuing an UPDATE).
 *
 * `slug` participates in the URL-safe unique-index constraint at the SQL
 * layer; callers (the IPC handler) should pre-validate against the same
 * `/^[a-z0-9][a-z0-9-]{0,62}$/` regex `create()` enforces so SQL UNIQUE
 * failures surface only for genuine duplicates, not malformed-by-
 * construction slugs.
 */
export interface UpdateCompanyInput {
  name?: string;
  slug?: string;
  settings?: Record<string, unknown>;
  icon?: string | null;
  theme?: string;
}

export interface UpdateCompanyCloudLinkInput {
  cloudWorkspaceId?: string | null;
  cloudTenantId?: string | null;
  cloudLinkState?: string;
  linkedDeviceId?: string | null;
  lastSyncedCursorJson?: string | null;
  lastSnapshotId?: string | null;
  lastSyncAt?: number | null;
  lastSyncError?: string | null;
}

type CompaniesDb<TRunResult> = BaseSQLiteDatabase<'sync', TRunResult, Schema>;

export function createCompaniesRepo<TRunResult>(db: CompaniesDb<TRunResult>) {
  return {
    /**
     * Insert a new company and return its generated id. Throws if the
     * slug violates the unique-index constraint.
     *
     * It starts on the Safe permission level, which is written with it: without
     * a permission nothing would be limited.
     */
    create(input: CreateCompanyInput): string {
      const id = nanoid();
      const workspaceOriginId = input.workspaceOriginId ?? id;
      const companyOriginId = input.companyOriginId ?? id;
      const now = Date.now();
      db.transaction((tx) => {
        tx.insert(companies)
          .values({
            id,
            name: input.name,
            slug: input.slug,
            createdAt: now,
            settingsJson: JSON.stringify(input.settings ?? {}),
            icon: input.icon ?? null,
            theme: input.theme ?? 'dark',
            workspaceOriginId,
            companyOriginId,
          })
          .run();
        for (const { resourceKind, resourceId } of SAFE_LEVEL_GRANTS) {
          tx.insert(authorityGrants)
            .values({
              id: nanoid(),
              scopeKind: 'company',
              scopeId: id,
              resourceKind,
              resourceId,
              permission: 'allow',
              createdAt: now,
              updatedAt: now,
            })
            .run();
        }
      });
      return id;
    },

    /** Return the company with a matching id, or null if none exists. */
    getById(id: string): CompanyRow | null {
      const row = db.select().from(companies).where(eq(companies.id, id)).get();
      return row ?? null;
    },

    /** Return the company with a matching slug, or null if none exists. */
    getBySlug(slug: string): CompanyRow | null {
      const row = db.select().from(companies).where(eq(companies.slug, slug)).get();
      return row ?? null;
    },

    /** Return every company row. Phase 1 is small enough that pagination is not needed. */
    list(): CompanyRow[] {
      return db.select().from(companies).all();
    },

    /**
     * Set the orchestrator-level status for a company.
     * Used by the meeting primitive: 'meeting' pauses dispatch,
     * 'running' resumes it. An archived company stays archived.
     */
    setStatus(id: string, status: string): void {
      // A meeting that ends after its workspace was archived must not bring it back.
      db.update(companies)
        .set({ status })
        .where(and(eq(companies.id, id), ne(companies.status, 'archived')))
        .run();
    },

    /**
     * Archive a company — soft delete. Sets `status = 'archived'` so
     * the orchestrator stops dispatching for it and the command
     * palette / copilot analyzer treat it as inactive.
     *
     * The status column is the single source of truth for "is this
     * company live?" — it already carries `running` / `meeting` /
     * `paused`, and `archived` slots in cleanly without adding a
     * migration. The column has no CHECK constraint at the schema
     * level (see M3), so this is a pure value-domain extension.
     *
     * **Idempotent:** calling archive on an already-archived company
     * is a no-op write; callers can safely retry. The IPC handler
     * in `companies.archive` calls `CopilotEventWindow.clear(id)` +
     * `CopilotAnalyzerService.stop(id)` BEFORE this write so mid-tick
     * analyzers cannot observe stale buffers post-archive — closes
     * M33 T3 follow-up F3.
     */
    archive(id: string): void {
      db.update(companies).set({ status: 'archived' }).where(eq(companies.id, id)).run();
    },

    /** Make an archived company live again. Leaves any other company alone. */
    restore(id: string): void {
      db.update(companies)
        .set({ status: 'running' })
        .where(and(eq(companies.id, id), eq(companies.status, 'archived')))
        .run();
    },

    /**
     * Update mutable fields of a company row. Only the keys present in
     * `patch` get written; empty patch is a no-op (no UPDATE issued).
     * Phase 5.6 M-C step e — restores Cluster A multi-company CRUD per
     * audit row 10.13. Backs the `companies.update` IPC handler.
     *
     * `settings` is serialized to JSON at the repo boundary (matches
     * `create()`'s convention). `slug` is NOT re-validated here — the
     * IPC handler runs the full URL-safe regex before calling; the SQL
     * UNIQUE constraint is the canonical last-line duplicate guard.
     *
     * No side effects at the repo layer: `company.updated` bus emit
     * lives on the handler so the repo stays free of event-bus imports
     * (same architectural boundary `archive()` observes).
     */
    update(id: string, patch: UpdateCompanyInput): void {
      const set: Record<string, unknown> = {};
      if (patch.name !== undefined) set.name = patch.name;
      if (patch.slug !== undefined) set.slug = patch.slug;
      if (patch.settings !== undefined) set.settingsJson = JSON.stringify(patch.settings);
      if (patch.icon !== undefined) set.icon = patch.icon;
      if (patch.theme !== undefined) set.theme = patch.theme;
      if (Object.keys(set).length === 0) return;
      db.update(companies).set(set).where(eq(companies.id, id)).run();
    },

    updateCloudLink(id: string, patch: UpdateCompanyCloudLinkInput): void {
      const set: Record<string, unknown> = {};
      if (patch.cloudWorkspaceId !== undefined) set.cloudWorkspaceId = patch.cloudWorkspaceId;
      if (patch.cloudTenantId !== undefined) set.cloudTenantId = patch.cloudTenantId;
      if (patch.cloudLinkState !== undefined) set.cloudLinkState = patch.cloudLinkState;
      if (patch.linkedDeviceId !== undefined) set.linkedDeviceId = patch.linkedDeviceId;
      if (patch.lastSyncedCursorJson !== undefined)
        set.lastSyncedCursorJson = patch.lastSyncedCursorJson;
      if (patch.lastSnapshotId !== undefined) set.lastSnapshotId = patch.lastSnapshotId;
      if (patch.lastSyncAt !== undefined) set.lastSyncAt = patch.lastSyncAt;
      if (patch.lastSyncError !== undefined) set.lastSyncError = patch.lastSyncError;
      if (Object.keys(set).length === 0) return;
      db.update(companies).set(set).where(eq(companies.id, id)).run();
    },

    /**
     * Hard-delete a company and every row scoped to it. Phase 5.6 M-C
     * step e — restores Cluster A multi-company CRUD per audit row 10.15.
     * Destructive sibling of `archive()`; the `companies.delete` IPC
     * handler routes here for user-intent "permanently remove".
     *
     * One transaction, so a failure leaves the company whole. Foreign keys are
     * on, so rows go before the rows they point at. Most tables that name the
     * company with ON DELETE CASCADE need no line here. Left on purpose: global
     * MCP servers (no company id).
     *
     * No-op on unknown id (the inner DELETE WHERE id = ? matches zero rows
     * and returns cleanly). The handler should pre-check via `getById()`
     * and throw a friendlier "company not found" if the caller expected a
     * hit — matches the employees-promote / employees-setManager pattern
     * where the IPC boundary owns the precondition guard.
     */
    delete(id: string): void {
      db.transaction((tx) => {
        // --- Phase 1: leaves that name the company only through a parent ---
        const threadIds = tx
          .select({ id: threads.id })
          .from(threads)
          .where(eq(threads.companyId, id));
        const ticketIds = tx
          .select({ id: tickets.id })
          .from(tickets)
          .where(eq(tickets.companyId, id));
        const projectIds = tx
          .select({ id: projects.id })
          .from(projects)
          .where(eq(projects.companyId, id));
        const employeeIds = tx
          .select({ id: employees.id })
          .from(employees)
          .where(eq(employees.companyId, id));
        // Runs name neither table with a foreign key, so nothing else removes them.
        const ofCompany = or(
          inArray(runs.employeeId, employeeIds),
          inArray(runs.threadId, threadIds),
        );
        const runIds = tx.select({ id: runs.id }).from(runs).where(ofCompany);
        tx.delete(toolCalls).where(inArray(toolCalls.runId, runIds)).run();
        tx.delete(runs).where(ofCompany).run();
        tx.delete(threadMembers).where(inArray(threadMembers.threadId, threadIds)).run();
        tx.delete(messages).where(inArray(messages.threadId, threadIds)).run();
        tx.delete(ticketAttachments).where(inArray(ticketAttachments.ticketId, ticketIds)).run();
        tx.delete(projectTickets)
          .where(
            or(
              inArray(projectTickets.ticketId, ticketIds),
              inArray(projectTickets.projectId, projectIds),
            ),
          )
          .run();

        // --- Phase 2: rows that point at threads, goals and employees ---
        tx.delete(pendingDelegations).where(eq(pendingDelegations.companyId, id)).run();
        tx.delete(meetings).where(eq(meetings.companyId, id)).run();
        tx.delete(tickets).where(eq(tickets.companyId, id)).run();
        tx.delete(projects).where(eq(projects.companyId, id)).run();

        // --- Phase 3: direct company-scoped children ------------------
        tx.delete(threads).where(eq(threads.companyId, id)).run();
        tx.delete(goals).where(eq(goals.companyId, id)).run();
        tx.delete(fileVault).where(eq(fileVault.companyId, id)).run();
        tx.delete(embeddings).where(eq(embeddings.companyId, id)).run();
        tx.delete(commandHistory).where(eq(commandHistory.companyId, id)).run();

        // --- Phase 4: loose-reference rows (no FK, cleaned for hygiene)
        // mcp_servers with NULL companyId are GLOBAL and must survive.
        // Only scoped rows get swept.
        tx.delete(mcpServers).where(eq(mcpServers.companyId, id)).run();
        tx.delete(events).where(eq(events.companyId, id)).run();

        // --- Phase 5: employees (CASCADEs org_edges via migration 0013)
        tx.delete(employees).where(eq(employees.companyId, id)).run();

        // --- Phase 6: copilot_insights (CASCADE via schema.ts; explicit
        //     for audit parity with the other tables)
        tx.delete(copilotInsights).where(eq(copilotInsights.companyId, id)).run();
        // Edges before nodes: an edge row references both of its endpoints.
        tx.delete(knowledgeEdges).where(eq(knowledgeEdges.companyId, id)).run();
        tx.delete(knowledgeNodes).where(eq(knowledgeNodes.companyId, id)).run();
        tx.delete(memoryFacts).where(eq(memoryFacts.companyId, id)).run();
        tx.delete(memorySummaries).where(eq(memorySummaries.companyId, id)).run();

        // --- Phase 7: the target row itself ---------------------------
        tx.delete(companies).where(eq(companies.id, id)).run();
      });
    },

    // NOTE (audit F8): `syncProviderToEmployees` used to live here and was
    // removed rather than repaired. It was unreachable (zero callers) and
    // wrong in both directions:
    //
    //   - the clear path's `and(...)` had a comment where its second
    //     predicate should have been, so it wiped `providerPref` for EVERY
    //     employee in the company — destroying explicit per-employee
    //     choices, not just inherited ones;
    //   - the set path matched `eq(providerPref, '')`, but the column is
    //     nullable and `employees.create` writes `?? null`, so the empty
    //     string never occurs and the update matched zero rows.
    //
    // It was also the wrong design: company-default inheritance is resolved
    // lazily at read time by `choiceFor` in provider-factory
    // (employee.providerPref -> company.settings.defaultProviderId ->
    // built-in fallbacks). Eagerly stamping the company default onto
    // employee rows would convert "inherits from company" into "explicitly
    // pinned", so a later change to the company default would silently stop
    // reaching those employees.
  };
}
