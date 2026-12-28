import type { CompanyImportPreview, CompanyPackageMissingSecretRef } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import { missingSecrets, secretBindings } from './package-secrets.js';

const openAiKey: CompanyPackageMissingSecretRef = {
  id: 's1',
  path: 'openai.apiKey',
  label: 'OpenAI API key',
  source: 'runtime-secret-ref',
  providerId: 'openai',
  key: 'apiKey',
  bindable: true,
};

describe('missingSecrets', () => {
  it('uses the detailed list when the package has one', () => {
    const preview = { missingSecretRefs: [openAiKey], missingSecrets: ['openai.apiKey'] };
    expect(missingSecrets(preview as unknown as CompanyImportPreview)).toEqual([openAiKey]);
  });

  it('still names the secrets of an older package, as ones to enter by hand', () => {
    const preview = { missingSecrets: ['settings.webhook'] };
    expect(missingSecrets(preview as unknown as CompanyImportPreview)).toMatchObject([
      { label: 'settings.webhook', bindable: false },
    ]);
  });
});

describe('secretBindings', () => {
  it('sends a trimmed key for its provider', () => {
    expect(secretBindings([openAiKey], { s1: ' sk-test ' })).toEqual([
      { providerId: 'openai', key: 'apiKey', value: 'sk-test' },
    ]);
  });

  it('leaves out blank keys and secrets that cannot be stored with the import', () => {
    const manual = { ...openAiKey, id: 's2', bindable: false };
    const noProvider = { ...openAiKey, id: 's3', providerId: undefined };
    expect(
      secretBindings([openAiKey, manual, noProvider], { s1: '  ', s2: 'typed', s3: 'typed' }),
    ).toEqual([]);
  });
});
