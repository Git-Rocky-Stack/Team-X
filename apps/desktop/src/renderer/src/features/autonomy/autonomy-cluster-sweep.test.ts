import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(join(here, file), 'utf8');
const sources = readdirSync(here).filter(
  (file) => /\.tsx?$/.test(file) && !file.includes('.test.'),
);

/** Hooks that tests and tooling find things by, and the file each lives in. */
const HOOKS: Record<string, readonly string[]> = {
  'autonomy-view.tsx': ['data-autonomy-view=""', 'data-autonomy-subview={subview}'],
  'cloud-link-panel.tsx': ['data-cloud-link-card=""'],
  'invites-panel.tsx': ['data-operator-invites=""', 'data-operator-invite={invite.id}'],
  'autonomy-doctor-panel.tsx': [
    'data-autonomy-doctor-panel=""',
    'data-autonomy-doctor-check={check.id}',
    'data-autonomy-doctor-finding={finding.id}',
  ],
  'autonomy-benchmark-panel.tsx': [
    'data-autonomy-benchmark-panel=""',
    'data-autonomy-benchmark-runtime={kind}',
    'data-autonomy-benchmark-scenario={scenarioId}',
  ],
  'benchmark-results.tsx': [
    'data-autonomy-benchmark-summary=""',
    'data-autonomy-benchmark-results=""',
    'data-autonomy-benchmark-runtime-group={kind}',
    'data-autonomy-benchmark-result={result.scenarioId}',
  ],
  'agent-improvement-panel.tsx': [
    'aria-label={`Open ${ticket.title}`}',
    'data-agent-improvement-panel=""',
    'data-agent-improvement-ticket={ticket.id}',
    'data-agent-improvement-recommendation={recommendation.id}',
    'data-agent-improvement-run-result=""',
    'data-agent-improvement-run={run.eventId}',
  ],
  'approvals-panel.tsx': ['data-approvals-panel=""', 'data-approval-card={item.id}'],
  'artifacts-panel.tsx': ['data-artifacts-panel=""', 'data-artifact-card={artifact.id}'],
  'memory-panel.tsx': ['data-memory-panel=""', 'data-memory-thread-select=""'],
  'memory-checkpoints.tsx': ['data-memory-checkpoint={checkpoint.id}'],
  'memory-context.tsx': ['data-memory-dropped-block={drop.blockId}'],
};

describe('autonomy panels', () => {
  it.each(Object.entries(HOOKS))('%s keeps its hooks', (file, hooks) => {
    const src = read(file);
    expect(src).toContain("from '@/components/console/index.js'");
    for (const hook of hooks) expect(src).toContain(hook);
  });

  it.each(sources)('%s has no retired composition', (file) => {
    const src = read(file);
    expect(src).not.toContain('mission-shell');
    expect(src).not.toMatch(/\bMission[A-Z]\w+/);
    expect(src).not.toMatch(/\bbg-black\b/);
    expect(src).not.toMatch(/border-white\/\d/);
    expect(src).not.toContain('font-mono');
    expect(src).not.toMatch(/text-(?:red|emerald|amber)-\d{2,3}/);
    expect(src).not.toMatch(/\brounded-(?:full|\[\d+px\])/);
  });

  it.each(sources)('%s draws no icon, dash or ornament', (file) => {
    const src = read(file);
    expect(src).not.toContain('lucide-react');
    expect(src).not.toMatch(/[\u2010-\u2015\u2022\u00b7\u2190-\u2bff\u{1f000}-\u{1faff}]/u);
  });
});
