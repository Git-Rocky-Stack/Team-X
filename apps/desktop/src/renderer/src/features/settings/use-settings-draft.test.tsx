/**
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useSettingsDraft } from './use-settings-draft.js';

interface Limits {
  steps: number;
  seconds: number;
}

const saved: Limits = { steps: 8, seconds: 120 };

function renderDraft(save: (changes: Partial<Limits>) => Promise<unknown>) {
  return renderHook(({ snapshot }) => useSettingsDraft<Limits>(snapshot, save), {
    initialProps: { snapshot: saved as Limits | undefined },
  });
}

describe('useSettingsDraft', () => {
  it('shows a change at once and sends only that change', () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderDraft(save);
    act(() => result.current.set('steps', 9));
    expect(result.current.values).toEqual({ steps: 9, seconds: 120 });
    expect(save).toHaveBeenCalledExactlyOnceWith({ steps: 9 });
  });

  it('keeps an earlier change that is still being saved', () => {
    const { result } = renderDraft(vi.fn().mockResolvedValue(undefined));
    act(() => result.current.set('steps', 9));
    act(() => result.current.set('seconds', 60));
    expect(result.current.values).toEqual({ steps: 9, seconds: 60 });
  });

  it('takes back only the change that failed to save', async () => {
    const save = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('disk full'));
    const { result } = renderDraft(save);
    act(() => result.current.set('steps', 9));
    act(() => result.current.set('seconds', 60));
    await waitFor(() => expect(result.current.values).toEqual({ steps: 9, seconds: 120 }));
  });

  it('gives way to the next saved snapshot', () => {
    const { result, rerender } = renderDraft(vi.fn().mockResolvedValue(undefined));
    act(() => result.current.set('steps', 99));
    rerender({ snapshot: { steps: 32, seconds: 120 } });
    expect(result.current.values).toEqual({ steps: 32, seconds: 120 });
  });

  it('sends nothing before the settings load, or for a value already shown', () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderDraft(save);
    act(() => result.current.set('steps', 8));
    rerender({ snapshot: undefined });
    act(() => result.current.set('steps', 9));
    expect(save).not.toHaveBeenCalled();
  });
});
