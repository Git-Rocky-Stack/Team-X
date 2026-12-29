/** @vitest-environment jsdom */
import { MutationObserver, QueryObserver, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { queryClient } from './query-client.js';

beforeEach(() => {
  queryClient.clear();
  queryClient.mount();
  onlineManager.setOnline(false);
});

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.unmount();
  queryClient.clear();
});

const pause = () => new Promise((resolve) => setTimeout(resolve, 20));

it('sends a command at once without a network, and not again when it is back', async () => {
  const send = vi.fn().mockResolvedValue('done');
  const mutation = new MutationObserver<string, Error, void>(queryClient, { mutationFn: send });
  mutation.mutate().catch(() => undefined);
  await pause();
  expect(send).toHaveBeenCalledTimes(1);

  // Whoever sent it can have closed the palette by now, so nothing may be left waiting.
  mutation.reset();
  onlineManager.setOnline(true);
  await pause();
  expect(send).toHaveBeenCalledTimes(1);
});

it('loads records without a network', async () => {
  const load = vi.fn().mockResolvedValue(['a ticket']);
  const query = new QueryObserver(queryClient, { queryKey: ['tickets'], queryFn: load });
  const stop = query.subscribe(() => undefined);
  await pause();
  expect(load).toHaveBeenCalledTimes(1);
  expect(query.getCurrentResult().data).toEqual(['a ticket']);
  stop();
});
