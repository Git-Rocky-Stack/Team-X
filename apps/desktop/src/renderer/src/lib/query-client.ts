import { QueryClient } from '@tanstack/react-query';

/**
 * Every query and mutation is a call to the main process, so the network has no say in them. Without
 * `networkMode` the library holds them back while the computer is offline: records do not load, and
 * a command goes out later, when nobody expects it any more.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      networkMode: 'always',
      staleTime: 5_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
    mutations: { networkMode: 'always' },
  },
});
