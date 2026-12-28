import { describe, expect, it } from 'vitest';

import { type PrivacyTier, isOllamaCloudModel, modelPrivacyTier } from './providers.js';

const OLLAMA = { privacyTier: 'local' as PrivacyTier, baseUrl: 'http://localhost:11434/api' };

describe('isOllamaCloudModel', () => {
  it.each(['glm-5.1:cloud', 'gpt-oss:120b-cloud', 'GPT-OSS:120B-Cloud', ' kimi-k2.5:cloud '])(
    'knows %s by its name',
    (model) => expect(isOllamaCloudModel(model)).toBe(true),
  );

  it.each(['llama3.1:8b', 'gpt-oss:20b', '', null, undefined])('takes %s for no cloud model', (m) =>
    expect(isOllamaCloudModel(m)).toBe(false),
  );
});

describe('modelPrivacyTier', () => {
  it('leaves a model that the server runs itself in the tier of its provider', () => {
    expect(modelPrivacyTier(OLLAMA, 'llama3.1:8b')).toBe('local');
    expect(modelPrivacyTier({ privacyTier: 'local' }, 'llama3.1:8b')).toBe('local');
  });

  it('puts a cloud model of a Local provider in Open-Source Cloud', () => {
    expect(modelPrivacyTier(OLLAMA, 'gpt-oss:120b-cloud')).toBe('open-source-cloud');
  });

  it.each(['', '  ', null, undefined])('does not take a missing name (%j) for a local model', (m) =>
    expect(modelPrivacyTier(OLLAMA, m)).toBe('open-source-cloud'),
  );

  it.each([
    'https://ollama.com/api',
    'https://OLLAMA.com',
    'https://ollama.com:443/v1',
    'https://ollama.com./api',
    'https://key@ollama.com/api',
    'https://a@b@ollama.com/api',
    'https://eu.ollama.com/api',
    'https://ollama.com\\api',
    'ollama.com',
  ])('does not take a model at %s for a local one, whatever it is called', (baseUrl) =>
    expect(modelPrivacyTier({ privacyTier: 'local', baseUrl }, 'gpt-oss:120b')).toBe(
      'open-source-cloud',
    ),
  );

  it.each([
    'http://192.168.1.20:11434/api',
    'http://notollama.com.lan:11434',
    'http://localhost:11434/ollama.com',
    'http://myollama.com:11434',
    'http://ollama.company.lan:11434',
  ])('leaves %s alone, which is another server', (baseUrl) =>
    expect(modelPrivacyTier({ privacyTier: 'local', baseUrl }, 'gpt-oss:20b')).toBe('local'),
  );

  it.each(['open-source-cloud', 'proprietary-cloud'] as const)(
    'never makes a provider in %s more private',
    (privacyTier) => {
      expect(modelPrivacyTier({ privacyTier }, 'gpt-oss:20b')).toBe(privacyTier);
      expect(modelPrivacyTier({ privacyTier }, 'gpt-oss:120b-cloud')).toBe(privacyTier);
      expect(modelPrivacyTier({ privacyTier }, '')).toBe(privacyTier);
    },
  );
});
