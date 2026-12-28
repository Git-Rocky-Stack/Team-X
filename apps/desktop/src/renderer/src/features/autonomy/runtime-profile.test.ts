import type { RuntimeProfileSummary } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import { buildRuntimeConfig, draftFromProfile } from './runtime-profile-draft.js';
import { countSecretRefs, runtimeFacts, runtimeStatus } from './runtime-profile-facts.js';

const SECRET = { type: 'secret_ref', providerId: 'anthropic', key: 'apiKey', version: 'latest' };

const profile: RuntimeProfileSummary = {
  id: 'rp1',
  companyId: 'c1',
  name: 'Workstation',
  slug: 'workstation',
  kind: 'bash',
  enabled: true,
  config: { command: 'runner.exe', workingDirectory: 'C:\\work', env: { API_KEY: SECRET } },
  lastHealthStatus: 'healthy',
  lastHealthMessage: null,
  lastValidatedAt: null,
  createdAt: 0,
  updatedAt: 0,
  executionMode: 'native',
  boundEmployeeIds: [],
  boundEmployeeCount: 0,
};

describe('buildRuntimeConfig', () => {
  it('keeps entries the form does not show, such as secret references', () => {
    const draft = { ...draftFromProfile(profile), command: ' other.exe ' };
    expect(buildRuntimeConfig(draft, profile)).toEqual({
      command: 'other.exe',
      workingDirectory: 'C:\\work',
      env: { API_KEY: SECRET },
    });
  });

  it.each(['codex', 'claude-code', 'cursor'] as const)('sets where %s runs', (kind) => {
    const draft = {
      ...draftFromProfile(null),
      kind,
      command: 'agent.exe',
      workingDirectory: ' C:\\work ',
    };
    expect(buildRuntimeConfig(draft, null)).toEqual({
      command: 'agent.exe',
      workingDirectory: 'C:\\work',
    });
  });

  it('removes a field that was cleared', () => {
    const draft = { ...draftFromProfile(profile), workingDirectory: '  ' };
    expect(buildRuntimeConfig(draft, profile)).not.toHaveProperty('workingDirectory');
  });

  it("drops the old kind's own fields when the kind changes", () => {
    const draft = {
      ...draftFromProfile(profile),
      kind: 'http' as const,
      baseUrl: 'http://127.0.0.1:8787',
    };
    expect(buildRuntimeConfig(draft, profile)).toEqual({
      baseUrl: 'http://127.0.0.1:8787',
      env: { API_KEY: SECRET },
    });
  });

  it('stores only what was filled in for a new profile', () => {
    expect(buildRuntimeConfig(draftFromProfile(null), null)).toEqual({});
  });
});

describe('runtime profile facts', () => {
  it('lets off beat unfinished, and unfinished beat health', () => {
    expect(runtimeStatus({ ...profile, enabled: false }).label).toBe('Off');
    expect(runtimeStatus({ ...profile, executionMode: 'planned' }).label).toBe('Not set up');
    expect(runtimeStatus(profile)).toEqual({ label: 'Ready', tone: 'go' });
  });

  it('counts nested secret references and never prints them', () => {
    expect(countSecretRefs(profile.config)).toBe(1);
    const facts = runtimeFacts(profile, []);
    expect(facts).toContainEqual({ label: 'Secrets', value: '1 stored secret' });
    expect(JSON.stringify(facts)).not.toContain('apiKey');
  });
});
