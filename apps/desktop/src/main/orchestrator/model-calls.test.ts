import type { ProviderStreamFn } from '@team-x/provider-router';
import { expect, it } from 'vitest';

import { createModelCalls } from './model-calls.js';

it('ends a stopped call although its provider goes on, and bills what had arrived', async () => {
  const stop = new AbortController();
  const reason = new Error('stopped');
  const goesOn: ProviderStreamFn = async function* () {
    yield { delta: 'x'.repeat(400) };
    stop.abort(reason);
    yield { delta: 'y'.repeat(400) };
    yield { delta: 'z'.repeat(400) };
    yield { done: true, usage: { promptTokens: 1, completionTokens: 300 } };
  };
  const calls = createModelCalls({ calcCost: () => '0.01', provider: 'p', model: 'm' });

  await expect(
    calls.ask({
      providerFactory: goesOn,
      system: 's'.repeat(40),
      messages: [],
      signal: stop.signal,
      runId: 'run',
      threadId: 'thread',
      companyId: 'company',
      employeeId: 'employee',
    }),
  ).rejects.toBe(reason);

  expect(calls.bill()).toMatchObject({
    promptTokens: 10,
    completionTokens: 200,
    costStatus: 'estimated',
  });
});
