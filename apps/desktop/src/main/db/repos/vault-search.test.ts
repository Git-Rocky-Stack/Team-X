/**
 * Vault search against the real full-text engine. The sql.js build the other
 * repo tests use has no FTS5, so they only ever reach the fallback.
 */

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { initFts5 } from '../fts5-init.js';
import * as schema from '../schema.js';
import { migrationsFolder } from '../test-helpers.js';

import { createCompaniesRepo } from './companies.js';
import { createVaultRepo } from './vault.js';

describe('vault search', () => {
  let raw: Database.Database;
  let search: (query: string) => string[];

  beforeEach(() => {
    raw = new Database(':memory:');
    const db = drizzle(raw, { schema });
    migrate(db, { migrationsFolder });
    expect(initFts5(db)).toBe(true);
    const companyId = createCompaniesRepo(db).create({ name: 'Acme', slug: 'acme' });
    const vault = createVaultRepo(db);
    const add = (originalName: string, extractedText: string) =>
      vault.create({
        companyId,
        filename: originalName,
        originalName,
        mimeType: 'text/plain',
        sizeBytes: 1,
        sha256: originalName,
        vaultPath: originalName,
        extractedText,
        uploadedBy: 'someone',
      });
    add('launch-plan.md', 'The rollout starts in March.');
    add('budget.csv', 'Travel, "hotels" and C++ training');
    add('notes.txt', 'Nothing to do with the others.');
    search = (query) => vault.search(companyId, query).map((hit) => hit.originalName);
  });

  afterEach(() => raw.close());

  it.each([
    ['a word in the text', 'rollout', ['launch-plan.md']],
    ['the start of a word', 'roll', ['launch-plan.md']],
    ['a file name with a hyphen', 'launch-plan', ['launch-plan.md']],
    ['a file name with its extension', 'budget.csv', ['budget.csv']],
    ['two words in any order', 'march rollout', ['launch-plan.md']],
    ['words that only appear apart', 'rollout hotels', []],
    ['a quote', '"hotels"', ['budget.csv']],
    ['an unfinished quote', '"hotels', ['budget.csv']],
    ['punctuation', 'C++', ['budget.csv']],
    ['words the query language reserves', 'rollout NOT march', []],
    ['a column filter', 'original_name:budget', []],
    ['only punctuation', '*', []],
    ['nothing', '   ', []],
  ])('%s', (_, query, hits) => {
    expect(search(query)).toEqual(hits);
  });
});
