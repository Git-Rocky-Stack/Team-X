/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { Company } from '@team-x/shared-types';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { applyFinish, finishFromTheme, useFinish } from './use-finish';

import { useAppStore } from '@/store/app-store';
import { company, installBridge, renderQueryHook } from '@/test/harness';

function setup(update: (request: unknown) => Promise<unknown>, theme: Company['theme'] = 'dark') {
  const saved = { theme };
  const requests = vi.fn(update);
  installBridge({
    companies: { list: async () => [company({ theme: saved.theme })], update: requests },
  });
  useAppStore.setState({ companyId: 'co-1' });
  const { result } = renderQueryHook(useFinish);
  return { result, requests, saved };
}

const isDark = () => document.documentElement.classList.contains('dark');

describe('finish', () => {
  it('is dark unless the company chose light', () => {
    expect(finishFromTheme('light')).toBe('light');
    expect(finishFromTheme('dark')).toBe('dark');
    expect(finishFromTheme(undefined)).toBe('dark');
  });

  it('is written to the root element', () => {
    applyFinish('dark');
    expect(isDark()).toBe(true);
    applyFinish('light');
    expect(isDark()).toBe(false);
  });
});

describe('useFinish', () => {
  it('follows the active company', async () => {
    const { result } = setup(async () => undefined, 'light');
    await waitFor(() => expect(result.current.finish).toBe('light'));
    expect(isDark()).toBe(false);
  });

  // These start light: dark is also what shows before the companies have loaded.
  it('turns the metal at once and saves the choice with the company', async () => {
    const { result, requests, saved } = setup(async () => {
      saved.theme = 'dark';
    }, 'light');
    await waitFor(() => expect(result.current.finish).toBe('light'));
    act(() => result.current.setFinish('dark'));
    await waitFor(() => expect(isDark()).toBe(true));
    expect(requests).toHaveBeenCalledExactlyOnceWith({
      companyId: 'co-1',
      theme: 'dark',
      settings: { theme: 'dark' },
    });
  });

  it('turns back when the choice could not be saved', async () => {
    let failSave = (_reason: Error): void => undefined;
    const saving = new Promise<unknown>((_resolve, reject) => {
      failSave = reject;
    });
    const { result } = setup(() => saving, 'light');
    await waitFor(() => expect(result.current.finish).toBe('light'));
    act(() => result.current.setFinish('dark'));
    await waitFor(() => expect(result.current.finish).toBe('dark'));
    failSave(new Error('disk full'));
    await waitFor(() => expect(result.current.finish).toBe('light'));
    expect(isDark()).toBe(false);
    expect(result.current.error).toEqual(new Error('disk full'));
    act(() => result.current.clearError());
    await waitFor(() => expect(result.current.error).toBeNull());
  });
});
