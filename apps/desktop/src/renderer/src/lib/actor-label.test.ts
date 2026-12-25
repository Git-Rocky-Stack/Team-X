/**
 * The operator used to be hard-coded as one person's name, and the meeting
 * thread showed employees by the first eight characters of their id.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { OPERATOR_LABEL, actorLabel } from './actor-label.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, rel), 'utf8');

const EMPLOYEES = [
  { id: 'emp-alice-0001', name: 'Alice' },
  { id: 'emp-bob-0002', name: 'Bob' },
];

describe('actorLabel', () => {
  it('labels the human operator "You"', () => {
    expect(OPERATOR_LABEL).toBe('You');
    expect(actorLabel({ id: 'rocky', kind: 'user' }, EMPLOYEES)).toBe('You');
  });

  it('names employees from the employees list', () => {
    expect(actorLabel({ id: 'emp-bob-0002', kind: 'employee' }, EMPLOYEES)).toBe('Bob');
  });

  it('calls the app itself Team-X', () => {
    expect(actorLabel({ id: 'system', kind: 'system' }, EMPLOYEES)).toBe('Team-X');
    expect(actorLabel({ id: 'x', kind: 'orchestrator' }, EMPLOYEES)).toBe('Team-X');
  });

  it('uses the caller fallback for an employee that is not in the list', () => {
    expect(actorLabel({ id: 'emp-gone', kind: 'employee' }, EMPLOYEES)).toBe('emp-gone');
    expect(actorLabel({ id: 'emp-gone', kind: 'employee' }, EMPLOYEES, 'Employee')).toBe(
      'Employee',
    );
  });
});

describe('operator / employee labels in consumers', () => {
  const consumers = {
    'audit-view.tsx': read('../features/audit/audit-view.tsx'),
    'commands-view.tsx': read('../features/dashboard/commands-view.tsx'),
    'meeting-detail.tsx': read('../features/meetings/meeting-detail.tsx'),
  };

  it.each(Object.entries(consumers))('%s does not hard-code an operator name', (_file, src) => {
    expect(src).not.toMatch(/['"]Rocky['"]/);
  });

  it('meeting-detail names employees from the employees list, not id prefixes', () => {
    const src = consumers['meeting-detail.tsx'];
    expect(src).not.toContain('authorId.slice(');
    expect(src).toContain('actorLabel(');
  });

  it('audit-view and commands-view share the operator label', () => {
    expect(consumers['audit-view.tsx']).toContain('actorLabel(');
    expect(consumers['commands-view.tsx']).toContain('commandActorLabel(');
    expect(read('../features/dashboard/commands-view-helpers.ts')).toContain('OPERATOR_LABEL');
  });
});
