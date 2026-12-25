/**
 * Test helpers for the DB layer — in-memory SQLite built on sql.js.
 *
 * Why sql.js: it is pure WASM, so a fresh in-memory database costs a few
 * milliseconds and needs no native module. Drizzle's `drizzle-orm/sql-js`
 * driver reads the same `schema.ts`, and the migrations are plain SQLite DDL.
 *
 * It has no FTS5, and it cannot show what a real file, a write-ahead log or the
 * native driver does. Tests about those open better-sqlite3 themselves, which
 * loads in Node and Electron alike (see `vault-search.test.ts`).
 *
 * Repos that need to work across both drivers are typed over a generic
 * `BaseSQLiteDatabase<'sync', TRunResult, Schema>` so the same factory
 * function accepts `BetterSQLite3Database<Schema>` at runtime and
 * `SQLJsDatabase<Schema>` under tests.
 */

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type SQLJsDatabase, drizzle } from 'drizzle-orm/sql-js';
import { migrate } from 'drizzle-orm/sql-js/migrator';
import initSqlJs, { type Database as RawSqlJsDatabase } from 'sql.js';

import * as schema from './schema.js';

const thisDir = dirname(fileURLToPath(import.meta.url));
export const migrationsFolder = join(thisDir, 'migrations');

let _SQL: Awaited<ReturnType<typeof initSqlJs>> | null = null;

/** Loads the sql.js WASM module once per process; databases after that are cheap. */
async function getSqlModule() {
  _SQL ??= await initSqlJs();
  return _SQL;
}

export interface TestDbHandle {
  db: SQLJsDatabase<typeof schema>;
  raw: RawSqlJsDatabase;
  close: () => void;
}

/**
 * Create a fresh in-memory SQLite database with every Team-X migration
 * applied, wrapped in the Drizzle sql-js driver. Each test should create
 * its own handle in `beforeEach` and close it in `afterEach`.
 */
export async function makeTestDb(): Promise<TestDbHandle> {
  const SQL = await getSqlModule();
  const raw = new SQL.Database();
  // Match the runtime pragmas from `createDb` that are meaningful under
  // sql.js. `journal_mode=WAL` and `synchronous=NORMAL` are no-ops in an
  // in-memory database, but `foreign_keys=ON` is essential — without it
  // FK-enforcement tests silently pass invalid inserts.
  raw.run('PRAGMA foreign_keys = ON');
  const db = drizzle(raw, { schema });
  migrate(db, { migrationsFolder });
  return {
    db,
    raw,
    close: () => raw.close(),
  };
}
