import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';

/** Render against a stubbed preload bridge, with queries and mutations that never retry. */
export function renderWithBridge(ui: ReactElement, bridge: Record<string, unknown>) {
  (window as unknown as { teamx: unknown }).teamx = bridge;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(ui, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}
