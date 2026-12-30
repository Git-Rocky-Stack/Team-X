import { describe, expect, it } from 'vitest';

import { holdsPasswords } from './password-files.js';

describe('a file that can hold passwords', () => {
  it.each([
    '.env',
    '.env.local',
    'production.env',
    'PRODUCTION.ENV',
    'production.env.',
    'production.env ',
    '.env.example',
    '.env-backup.txt',
    'app.env.json',
    'process.env.md',
    // A character that nobody sees.
    'production.\u200Benv',

    // One of the four words, in a file of data.
    'credential.json',
    'credentials.json',
    'secret.txt',
    'secrets.yaml',
    'SECRETS.YAML',
    'client_secret_123.json',
    'aws-credentials.csv',
    'prod.secrets.yml',
    'secrets (1).yaml',
    '[secrets] prod.toml',
    '.secrets.json',
    'secrets.\u200Byaml',
    ...['json5', 'jsonc', 'ini', 'cfg', 'conf', 'config', 'properties', 'xml', 'tsv'].map(
      (ending) => `secrets.${ending}`,
    ),
    // As AWS names it, without an ending.
    'credentials',
    '.credentials',
    'aws-credentials',
    // Written together.
    'clientSecret.json',
    'secretKeys.json',
    'AWSCredentials.csv',
    'SECRETs.yaml',
    'secretsDB.json',
    'clientSecretID.json',
    'secretsV2.yaml',
    'credentialsAWS.json',
    // Numbered.
    'secrets1.json',
    'secrets2024.yaml',
    '2secrets.toml',
    'credentials_2.txt',
    'clientSecret2.json',
    // A copy.
    'secrets.yaml.bak',
    'secrets.yaml.old',
    'secrets.yaml.orig',
    'secrets.yaml.BACKUP',
    'secrets.yaml~',
    'secrets.yaml.',
    'secrets.yaml ',
    'secrets.yaml.bak.old~ ',
    'credentials.bak',
  ])('is %j', (name) => expect(holdsPasswords(name)).toBe(true));

  it.each([
    'env.txt',
    'environment.md',
    'open.envelope.txt',
    'production_env.txt',
    'environment',

    // Another word.
    'secretary.json',
    'secretsauce.yaml',
    'Sekretariat.md',
    'mySecretary.json',
    'mySecretaryDB.json',
    'nosecrets.txt',
    'accredentials.csv',
    'secret\u00E9.json',
    'settings.json',
    'secretary1.json',
    // Not a file of data.
    'secrets-management.md',
    'trade-secrets.pdf',
    'credentials-policy.docx',
    'secrets-management.md.bak',
    'secrets.json.md',
    'secrets.ts',
  ])('is not %j', (name) => expect(holdsPasswords(name)).toBe(false));
});
