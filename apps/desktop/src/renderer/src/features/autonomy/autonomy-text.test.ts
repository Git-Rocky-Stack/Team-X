import type { ApprovalItem, ArtifactRecord, OperatorMembership } from '@team-x/shared-types';
import { ARTIFACT_SOURCE_KINDS } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import { LINK_STATES, approves, manages } from './access-labels.js';
import { describeApproval } from './approval-text.js';
import {
  ARTIFACT_SOURCES,
  artifactBody,
  artifactSourceLabel,
  artifactTitle,
  previewFacts,
} from './artifact-text.js';
import { contextBlockTitle } from './context-titles.js';

const names = {
  extensions: new Map([['ext1', 'Repository tools']]),
  targets: {
    company: [{ id: 'c1', name: 'Acme' }],
    employee: [{ id: 'e1', name: 'Noor Haddad' }],
    'runtime-profile': [],
    routine: [],
  },
};

const approval = (item: Partial<ApprovalItem>) =>
  describeApproval(
    { subjectRefId: 'x', summary: '', payload: null, ...item } as ApprovalItem,
    names,
  );

describe('approval text', () => {
  it('names what a budget request is about instead of its id', () => {
    const { title } = approval({
      kind: 'budget-exception',
      summary: 'Budget approval required for employee scope e1.',
      payload: { scopeKind: 'employee', scopeRefId: 'e1', currentSpendUsd: '27.4' },
    });
    expect(title).toBe('Spend by Noor Haddad is past the approval line');
  });

  it('says when the target has since been deleted', () => {
    const { title } = approval({
      kind: 'budget-exception',
      payload: { scopeKind: 'routine', scopeRefId: 'gone' },
    });
    expect(title).toContain('Deleted routine');
  });

  it('names the extension that asks for authority', () => {
    const { title, reason, facts } = approval({
      kind: 'authority-request',
      payload: { extensionId: 'ext1', resourceKind: 'path', resourceId: 'C:/x', reason: 'Builds.' },
    });
    expect(title).toBe('Repository tools asks to use a folder or file');
    expect(reason).toBe('Builds.');
    expect(facts).toContainEqual({
      label: 'Counts for',
      value: 'Every employee in this workspace, with all their tools, while the skill is on',
    });
  });

  it('says so when an extension asks for everything', () => {
    const { title } = approval({
      kind: 'authority-request',
      payload: { extensionId: 'ext1', resourceKind: 'capability', resourceId: '*' },
    });
    expect(title).toBe('Repository tools asks for every capability');
  });
});

const artifact = (record: Partial<ArtifactRecord>) =>
  ({ title: 'Stored title', summary: null, preview: null, ...record }) as ArtifactRecord;

describe('artifact text', () => {
  it('gives every source its own label and filter', () => {
    expect(ARTIFACT_SOURCES.map((source) => source.value).sort()).toEqual(
      [...ARTIFACT_SOURCE_KINDS].sort(),
    );
    // Runtime output used to be labelled as an uploaded file.
    expect(artifactSourceLabel('runtime-execution')).toBe('Runtime output');
    expect(artifactSourceLabel('vault-file')).toBe('File');
  });

  it('retitles decisions that were stored with a raw id', () => {
    const preview = { decision: 'approved', subjectRefKind: 'budget-policy' };
    expect(artifactTitle(artifact({ sourceKind: 'approval-decision', preview }))).toBe(
      'Budget request approved',
    );
    expect(
      artifactTitle(
        artifact({
          sourceKind: 'approval-decision',
          preview: { decision: 'approved', subjectRefKind: 'pending-delegation' },
        }),
      ),
    ).toBe('Stored title');
  });

  it('shows the whole runtime reply, not the cut summary', () => {
    const record = artifact({
      sourceKind: 'runtime-execution',
      summary: 'The first li',
      preview: { outputText: 'The first line.\nThe second.' },
    });
    expect(artifactBody(record)).toBe('The first line.\nThe second.');
    expect(artifactBody({ ...record, preview: null })).toBe('The first li');
  });

  it('spells out facts, flattens usage and leaves ids out', () => {
    expect(
      previewFacts({
        adapterKind: 'claude-code',
        runId: 'r1',
        usage: { inputTokens: 1200 },
        sizeBytes: null,
        outputText: 'text',
      }),
    ).toEqual([
      { label: 'Runtime', value: 'Claude Code' },
      { label: 'Input tokens', value: (1200).toLocaleString() },
    ]);
  });
});

describe('context block titles', () => {
  const records = {
    tickets: [{ id: 't1', title: 'Fix the installer' }],
  };
  it.each([
    ['ticket', 'Ticket t1', 't1', 'Fix the installer'],
    ['ticket', 'Attached files', null, 'Attached files'],
    ['routine', 'Routine Run Morning triage', 'run9', 'Morning triage'],
    ['approval', 'Approval authority-request', 'a1', 'Authority request'],
    ['project', 'Project Onboarding', 'p1', 'Onboarding'],
    ['retrieval', 'Retrieved ticket t9', 't9', 'Found in ticket'],
    ['digest', 'Thread Digest', null, 'Thread digest'],
  ] as const)('%s', (kind, title, sourceRefId, expected) => {
    expect(contextBlockTitle({ kind, title, sourceRefId }, records)).toBe(expected);
  });
});

describe('access labels', () => {
  const membership = {
    canApproveBudget: true,
    canApproveAuthority: false,
    canManageRoutines: false,
    canManageRuntimes: false,
  } as OperatorMembership;

  it('lists what an operator may do, or None', () => {
    expect(approves(membership)).toBe('Budgets');
    expect(approves({ ...membership, canApproveAuthority: true })).toBe('Budgets, authority');
    expect(manages(membership)).toBe('None');
  });

  it('does not light a link that reaches no hosted service', () => {
    expect(LINK_STATES.linked.tone).toBe('off');
  });
});
