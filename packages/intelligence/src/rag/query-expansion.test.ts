/**
 * Query-expansion service statistics.
 *
 * `avgExpansionsPerQuery` used to return the running total itself, so the
 * "average" grew without bound with every query. The service now counts the
 * variants it generates (the original query excluded) and divides by the
 * number of queries it expanded.
 */

import { describe, expect, it } from 'vitest';
import {
  createQueryExpansionService,
  expandQueryWithEntities,
  expandQueryWithSynonyms,
} from './query-expansion.js';

describe('createQueryExpansionService — getStats', () => {
  it('reports zeros before any query is expanded', () => {
    const svc = createQueryExpansionService({});
    expect(svc.getStats()).toEqual({
      totalExpansions: 0,
      avgExpansionsPerQuery: 0,
      methodCounts: {},
    });
  });

  it('averages generated variants over queries expanded', async () => {
    const svc = createQueryExpansionService({});
    const queries = ['show blocked tickets', 'what is the status of the launch project'];

    let variants = 0;
    for (const q of queries) {
      const expanded = await svc.expand(q, { companyId: 'co-1' });
      variants += expanded.expansions.filter((e) => e !== q).length;
    }

    // Fixture sanity: the deterministic strategies do produce variants, so
    // the average below is a real division rather than 0/2.
    expect(variants).toBeGreaterThan(0);

    const stats = svc.getStats();
    expect(stats.totalExpansions).toBe(variants);
    expect(stats.avgExpansionsPerQuery).toBeCloseTo(variants / queries.length);
  });
});

describe('names with special characters', () => {
  const projects = (...names: string[]) => ({
    companyId: 'co-1',
    projects: names.map((name, i) => ({ id: `prj-${i}`, name, aliases: [] })),
  });

  it.each([
    ['C++ migration', 'status of C++ migration?', 'status of prj-0?'],
    ['Site (v2)', 'status of Site (v2)', 'status of prj-0'],
    ['Q1 [draft', 'open Q1 [draft now', 'open prj-0 now'],
    ['Café', 'who runs the café?', 'who runs the prj-0?'],
  ])('finds the project %s by its literal name', (name, query, expanded) => {
    expect(expandQueryWithEntities(query, projects(name)).expansions).toEqual([query, expanded]);
  });

  it('matches whole names only', () => {
    const query = 'status of websites in Cafétown';
    expect(expandQueryWithEntities(query, projects('Site', 'Café', 'a.b')).expansions).toEqual([
      query,
    ]);
    expect(expandQueryWithEntities('open axb', projects('a.b')).expansions).toEqual(['open axb']);
  });

  it('finds employees and their aliases', () => {
    const context = {
      companyId: 'co-1',
      employees: [{ id: 'emp-1', name: 'Ada (CTO)', aliases: ['A.L.'] }],
    };
    const { expansions } = expandQueryWithEntities('ask Ada (CTO), A.L.', context);
    expect(expansions).toEqual(['ask Ada (CTO), A.L.', 'ask emp-1, A.L.', 'ask Ada (CTO), emp-1']);
  });

  it('inserts a synonym literally', () => {
    const context = { companyId: 'co-1', domainSynonyms: new Map([['price', ['$& tag']]]) };
    expect(expandQueryWithSynonyms('the price', context).expansions).toEqual([
      'the price',
      'the (price|$& tag)',
    ]);
  });
});
