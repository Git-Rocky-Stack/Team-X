/**
 * Unit tests for the DB client singleton state machine + pragma orchestration.
 *
 * The driver and the drizzle wrapper are mocked so these tests can assert the
 * pragmas and the lifecycle calls themselves. What SQLite does with them is
 * covered by the tests that open a real database.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// vi.hoisted() co-hoists these mock fns to the top of the file alongside
// vi.mock, so the factories below can reference them without hitting the
// temporal-dead-zone that bites plain `const` declarations used in hoisted
// factories.
const { pragmaMock, closeMock, DatabaseMock, drizzleMock } = vi.hoisted(() => {
  const pragma = vi.fn();
  const close = vi.fn();
  // A class, so `new Database(':memory:')` constructs it: Vitest 4 refuses to
  // `new` an arrow mock, and Biome rewrites a plain `function` into an arrow.
  // Wrapped in vi.fn() so the constructor calls stay assertable.
  const dbCtor = vi.fn(
    class {
      readonly pragma = pragma;
      readonly close = close;
      constructor(readonly path: string) {}
    },
  );
  const drz = vi.fn((raw: unknown, opts: unknown) => ({
    __mockDrizzle: true,
    raw,
    opts,
  }));
  return { pragmaMock: pragma, closeMock: close, DatabaseMock: dbCtor, drizzleMock: drz };
});

vi.mock('better-sqlite3', () => ({ default: DatabaseMock }));
vi.mock('drizzle-orm/better-sqlite3', () => ({ drizzle: drizzleMock }));

import { closeDb, createDb, getDb, initDb } from './client.js';

describe('db/client', () => {
  beforeEach(() => {
    // Ensure each test starts with no cached singleton.
    closeDb();
    pragmaMock.mockClear();
    closeMock.mockClear();
    DatabaseMock.mockClear();
    drizzleMock.mockClear();
  });

  afterEach(() => {
    closeDb();
  });

  describe('createDb', () => {
    it('opens better-sqlite3 with the provided path', () => {
      createDb(':memory:');
      expect(DatabaseMock).toHaveBeenCalledTimes(1);
      expect(DatabaseMock).toHaveBeenCalledWith(':memory:');
    });

    it('sets journal_mode=WAL, foreign_keys=ON, synchronous=NORMAL', () => {
      createDb(':memory:');
      expect(pragmaMock).toHaveBeenCalledTimes(3);
      expect(pragmaMock).toHaveBeenNthCalledWith(1, 'journal_mode = WAL');
      expect(pragmaMock).toHaveBeenNthCalledWith(2, 'foreign_keys = ON');
      expect(pragmaMock).toHaveBeenNthCalledWith(3, 'synchronous = NORMAL');
    });

    it('returns a handle containing both the drizzle db and the raw connection', () => {
      const handle = createDb(':memory:');
      expect(handle.db).toBeDefined();
      expect(handle.raw).toBeDefined();
      expect((handle.db as unknown as { __mockDrizzle: boolean }).__mockDrizzle).toBe(true);
    });

    it('does not mutate the singleton cache — createDb is pure', () => {
      createDb(':memory:');
      expect(() => getDb()).toThrow(/not initialized/);
    });
  });

  describe('initDb / getDb / closeDb singleton', () => {
    it('getDb before initDb throws', () => {
      expect(() => getDb()).toThrow(/not initialized/);
    });

    it('initDb caches a handle and returns it', () => {
      const handle = initDb(':memory:');
      expect(handle.db).toBeDefined();
      expect(handle.raw).toBeDefined();
    });

    it('initDb called twice throws', () => {
      initDb(':memory:');
      expect(() => initDb(':memory:')).toThrow(/already initialized/);
    });

    it('getDb after initDb returns the initialized drizzle db', () => {
      const handle = initDb(':memory:');
      expect(getDb()).toBe(handle.db);
    });

    it('closeDb closes the raw connection and resets the cache', () => {
      initDb(':memory:');
      closeDb();
      expect(closeMock).toHaveBeenCalledTimes(1);
      expect(() => getDb()).toThrow(/not initialized/);
    });

    it('closeDb before initDb is a no-op', () => {
      expect(() => closeDb()).not.toThrow();
      expect(closeMock).not.toHaveBeenCalled();
    });

    it('initDb works again after closeDb (full lifecycle)', () => {
      initDb(':memory:');
      closeDb();
      const handle2 = initDb(':memory:');
      expect(handle2.db).toBeDefined();
      expect(getDb()).toBe(handle2.db);
    });
  });
});
