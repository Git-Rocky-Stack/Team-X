import type { ProviderStreamEvent, ProviderStreamFn } from '@team-x/provider-router';
import { describe, expect, it, vi } from 'vitest';

import { probeProvider } from './provider-probe.js';

function factoryWith(stream: ProviderStreamFn) {
  return {
    create: vi.fn(async () => ({ providerName: 'openai', model: 'gpt-6-luna', stream })),
  };
}

function replies(...events: ProviderStreamEvent[]): ProviderStreamFn {
  return async function* () {
    yield* events;
  };
}

describe('probeProvider', () => {
  it('succeeds once the default model answers, and names that model', async () => {
    const factory = factoryWith(replies({ delta: 'OK' }));
    await expect(probeProvider(factory, 'openai')).resolves.toEqual({
      ok: true,
      detail: 'gpt-6-luna answered',
    });
    expect(factory.create).toHaveBeenCalledWith({ providerId: 'openai' });
  });

  it('closes the reply at its first words, so no more is generated', async () => {
    const closed = vi.fn();
    const stream: ProviderStreamFn = async function* () {
      try {
        yield { delta: 'O' };
        yield { delta: 'K' };
      } finally {
        closed();
      }
    };
    await probeProvider(factoryWith(stream), 'openai');
    expect(closed).toHaveBeenCalledOnce();
  });

  it('counts a finished turn without text as an answer', async () => {
    const done = { done: true, usage: { promptTokens: 9, completionTokens: 1 } };
    await expect(probeProvider(factoryWith(replies(done)), 'x')).resolves.toMatchObject({
      ok: true,
    });
  });

  it('passes on what the provider says is wrong', async () => {
    const stream = (() => {
      throw new Error('Incorrect API key provided.');
    }) as unknown as ProviderStreamFn;
    await expect(probeProvider(factoryWith(stream), 'openai')).resolves.toEqual({
      ok: false,
      error: 'Incorrect API key provided.',
    });
  });

  it('passes on a refusal by the privacy limit without sending anything', async () => {
    const factory = { create: vi.fn().mockRejectedValue(new Error('Privacy allows Local Only.')) };
    await expect(probeProvider(factory, 'openai')).resolves.toEqual({
      ok: false,
      error: 'Privacy allows Local Only.',
    });
  });

  it('gives up on a provider that never answers', async () => {
    const stream: ProviderStreamFn = async function* ({ signal }) {
      await new Promise((_, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason));
      });
      yield {};
    };
    await expect(probeProvider(factoryWith(stream), 'openai', 20)).resolves.toEqual({
      ok: false,
      error: 'No answer within 0.02 seconds.',
    });
  });

  it('reports a reply that ends before anything arrives', async () => {
    await expect(probeProvider(factoryWith(replies()), 'openai')).resolves.toEqual({
      ok: false,
      error: 'gpt-6-luna sent no answer.',
    });
  });
});
