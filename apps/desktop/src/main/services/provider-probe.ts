import type { TestProviderConnectionResponse } from '@team-x/shared-types';

import type { ProviderFactory } from './provider-factory.js';

const TIMEOUT_MS = 20_000;

/**
 * Asks the provider's default model for a one-word reply and stops at the first
 * sign of one. A stored key proves nothing: it can be mistyped, expired or out
 * of credit, and the model can have been retired since the app was built.
 */
export async function probeProvider(
  factory: Pick<ProviderFactory, 'create'>,
  providerId: string,
  timeoutMs = TIMEOUT_MS,
): Promise<TestProviderConnectionResponse> {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const { model, stream } = await factory.create({ providerId });
    const events = stream({
      system: 'Reply with the word OK and nothing else.',
      messages: [{ role: 'user', content: 'Are you there?' }],
      signal: timeout,
    });
    for await (const event of events) {
      if (event.delta || event.done) return { ok: true, detail: `${model} answered` };
    }
    return { ok: false, error: `${model} sent no answer.` };
  } catch (err) {
    if (timeout.aborted) {
      return { ok: false, error: `No answer within ${timeoutMs / 1000} seconds.` };
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
