import { describe, expect, it } from 'vitest';

import { type EntityContext, createQueryExpansionService } from './query-expansion.js';

const COMPANY: EntityContext = { companyId: 'co-1' };

async function expansions(query: string, context: EntityContext = COMPANY): Promise<string[]> {
  return (await createQueryExpansionService().expand(query, context)).expansions;
}

describe('createQueryExpansionService', () => {
  it('leads with the question itself and gives every expansion a weight', async () => {
    const context = { ...COMPANY, projects: [{ id: 'prj-1', name: 'Atlas', aliases: [] }] };
    const expanded = await createQueryExpansionService().expand('Atlas budget', context);

    expect(expanded.expansions).toEqual(['Atlas budget', 'What is Atlas budget?', 'prj-1 budget']);
    expect(expanded.weights).toEqual([1, 0.7, 0.72]);
  });

  it('adds passages the model drafts, at a lower weight', async () => {
    const prompts: string[] = [];
    const service = createQueryExpansionService({
      complete: async (prompt) => {
        prompts.push(prompt);
        return [
          'The certificate expired on Friday.',
          'Too short.',
          'Renewal waits for the finance team.',
          'Dana asked the vendor for a new one.',
          'The release moves to next Tuesday.',
        ].join('\n\n');
      },
    });

    const expanded = await service.expand('why is it late', COMPANY);

    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('Question: why is it late');
    expect(expanded.expansions.slice(2)).toEqual([
      'The certificate expired on Friday.',
      'Renewal waits for the finance team.',
      'Dana asked the vendor for a new one.',
    ]);
    expect(expanded.weights.slice(2)).toEqual([0.3, 0.3, 0.3]);
  });

  it('returns each wording once and at most eight', async () => {
    const employees = Array.from({ length: 12 }, (_, i) => ({
      id: `emp-${i % 11}`,
      name: 'Ada',
      aliases: [],
    }));
    const found = await expansions('ask Ada', { ...COMPANY, employees });

    expect(found).toHaveLength(8);
    expect(new Set(found).size).toBe(8);
  });
});

describe('names with special characters', () => {
  const projects = (...names: string[]): EntityContext => ({
    ...COMPANY,
    projects: names.map((name, i) => ({ id: `prj-${i}`, name, aliases: [] })),
  });

  it.each([
    ['C++ migration', 'status of C++ migration?', 'status of prj-0?'],
    ['Site (v2)', 'status of Site (v2)', 'status of prj-0'],
    ['Q1 [draft', 'open Q1 [draft now', 'open prj-0 now'],
    ['Café', 'who runs the café?', 'who runs the prj-0?'],
  ])('finds the project %s by its literal name', async (name, query, expanded) => {
    expect(await expansions(query, projects(name))).toEqual([query, `What is ${query}?`, expanded]);
  });

  it('matches whole names only', async () => {
    const query = 'status of websites in Cafétown';
    expect(await expansions(query, projects('Site', 'Café', 'a.b'))).toHaveLength(2);
    expect(await expansions('open axb', projects('a.b'))).toHaveLength(2);
  });

  it('finds employees and their aliases', async () => {
    const employees = [{ id: 'emp-1', name: 'Ada (CTO)', aliases: ['A.L.'] }];
    expect((await expansions('ask Ada (CTO), A.L.', { ...COMPANY, employees })).slice(2)).toEqual([
      'ask emp-1, A.L.',
      'ask Ada (CTO), emp-1',
    ]);
  });
});
