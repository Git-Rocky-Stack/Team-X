import { describe, expect, it } from 'vitest';

import {
  type PrivacyTier,
  addressPlace,
  canBeLocal,
  isOllamaCloudModel,
  isUnreadableProviderId,
  modelPrivacyTier,
  providerPrivacyTier,
} from './providers.js';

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
    'https:/ollama.com/v1',
    'https:ollama.com/v1',
    'https:///ollama.com/v1',
    'https:\\\\ollama.com/v1',
    'https://ollama%2Ecom/v1',
    'https://%6Fllama.com/v1',
    'https://ollama\uFF0Ecom/v1',
    'https://ollama\u3002com/v1',
    'https://\uFF4Fllama.com/v1',
    'https://ollama.com../v1',
    'https://api.ollama.com./v1',
    ' https://ollama.com/v1 ',
    'https://ol\nlama.com/v1',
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
    'https://evilollama.com/v1',
    'https://ollama.com.evil.lan/v1',
    'https://ollama.com@box.lan/v1',
    'http://box.lan/v1?via=//ollama.com',
    'http://[::1]:11434',
    'http://ollama.company.lan:11434',
  ])('leaves %s alone, which is another server', (baseUrl) =>
    expect(modelPrivacyTier({ privacyTier: 'local', baseUrl }, 'gpt-oss:20b')).toBe('local'),
  );

  // Nothing says where such a request would go, so it does not count as this computer.
  it.each([
    'ollama.com',
    'localhost:11434',
    '//localhost',
    'http://',
    '   ',
    'file:///v1',
    'http://a b',
  ])('does not take %j, which is no web address, for a local server', (baseUrl) => {
    expect(modelPrivacyTier({ privacyTier: 'local', baseUrl }, 'gpt-oss:20b')).toBe(
      'open-source-cloud',
    );
    expect(addressPlace(baseUrl)).toBe('unreadable');
  });

  it('takes a missing address for this computer, which is where Ollama is by default', () => {
    expect(addressPlace(undefined)).toBe('own-server');
    expect(addressPlace('')).toBe('own-server');
    expect(addressPlace('https:/ollama.com/v1')).toBe('ollama-cloud');
  });

  it.each(['open-source-cloud', 'proprietary-cloud'] as const)(
    'never makes a provider in %s more private',
    (privacyTier) => {
      expect(modelPrivacyTier({ privacyTier }, 'gpt-oss:20b')).toBe(privacyTier);
      expect(modelPrivacyTier({ privacyTier }, 'gpt-oss:120b-cloud')).toBe(privacyTier);
      expect(modelPrivacyTier({ privacyTier }, '')).toBe(privacyTier);
    },
  );
});

describe('providerPrivacyTier', () => {
  it.each(['ollama', 'custom-openai'])('lets %s be Local, wherever its address is', (kind) => {
    expect(canBeLocal(kind)).toBe(true);
    expect(providerPrivacyTier(kind, 'local')).toBe('local');
  });

  it.each([
    ['anthropic', 'proprietary-cloud'],
    ['openai', 'proprietary-cloud'],
    ['google', 'proprietary-cloud'],
    ['openrouter', 'proprietary-cloud'],
    ['groq', 'open-source-cloud'],
    ['together', 'open-source-cloud'],
    ['fireworks', 'open-source-cloud'],
    ['a-kind-of-tomorrow', 'proprietary-cloud'],
    ['constructor', 'proprietary-cloud'],
  ])('takes %s that says Local for %s', (kind, tier) => {
    expect(canBeLocal(kind)).toBe(false);
    expect(providerPrivacyTier(kind, 'local')).toBe(tier);
  });

  it('leaves every other choice as it was saved', () => {
    for (const kind of ['ollama', 'custom-openai', 'openai', 'groq']) {
      for (const saved of ['open-source-cloud', 'proprietary-cloud'] as const) {
        expect(providerPrivacyTier(kind, saved), `${kind} ${saved}`).toBe(saved);
      }
    }
  });
});

describe('isUnreadableProviderId', () => {
  it('tells the id of a provider that somebody added from one that came with Team-X', () => {
    expect(isUnreadableProviderId('dc92a4c1-6977-49a3-9b11-8aa9a1de849e')).toBe(true);
    for (const id of [
      'groq',
      'ollama-local',
      'dc92a4c1',
      '',
      'x dc92a4c1-6977-49a3-9b11-8aa9a1de849e',
    ]) {
      expect(isUnreadableProviderId(id)).toBe(false);
    }
  });
});
