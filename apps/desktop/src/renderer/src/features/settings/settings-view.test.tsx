/**
 * Which section lives on which tab, and that a link from another view lands on
 * its section. The sections themselves are stubbed: each has its own tests.
 *
 * @vitest-environment jsdom
 */
import '@/components/console/test-setup';

import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SECTION_TAB, SETTINGS_TABS } from './settings-tabs.js';
import { SettingsView } from './settings-view.js';

import { type SettingsSectionFocus, useAppStore } from '@/store/app-store.js';

const stub = vi.hoisted(() => (name: string) => {
  const Stub = () => <p>{name}</p>;
  return Stub;
});

vi.mock('./agentic-section.js', () => ({ AgenticSection: stub('AgenticSection') }));
vi.mock('./archived-workspaces-section.js', () => ({
  ArchivedWorkspacesSection: stub('ArchivedWorkspacesSection'),
}));
vi.mock('./backup-section.js', () => ({ BackupSection: stub('BackupSection') }));
vi.mock('./concurrency-section.js', () => ({ ConcurrencySection: stub('ConcurrencySection') }));
vi.mock('./copilot-section.js', () => ({ CopilotSection: stub('CopilotSection') }));
vi.mock('./enhanced-ai-section.js', () => ({ EnhancedAiSection: stub('EnhancedAiSection') }));
vi.mock('./extensions-section.js', () => ({ ExtensionsSection: stub('ExtensionsSection') }));
vi.mock('./memory-section.js', () => ({ MemorySection: stub('MemorySection') }));
vi.mock('./paperclip-import-section.js', () => ({
  PaperclipImportSection: stub('PaperclipImportSection'),
}));
vi.mock('./permissions-section.js', () => ({ PermissionsSection: stub('PermissionsSection') }));
vi.mock('./planner-section.js', () => ({ PlannerSection: stub('PlannerSection') }));
vi.mock('./portability-section.js', () => ({ PortabilitySection: stub('PortabilitySection') }));
vi.mock('./privacy-section.js', () => ({ PrivacySection: stub('PrivacySection') }));
vi.mock('./private-operator-section.js', () => ({
  PrivateOperatorSection: stub('PrivateOperatorSection'),
}));
vi.mock('./providers-section.js', () => ({ ProvidersSection: stub('ProvidersSection') }));
vi.mock('./rag-section.js', () => ({ RagSection: stub('RagSection') }));
vi.mock('./runtime-section.js', () => ({ RuntimeSection: stub('RuntimeSection') }));
vi.mock('./updater-section.js', () => ({ UpdaterSection: stub('UpdaterSection') }));

const TAB_CONTENTS: Record<string, string[]> = {
  Providers: ['ProvidersSection', 'RagSection', 'EnhancedAiSection'],
  Agents: ['AgenticSection', 'PlannerSection', 'MemorySection', 'CopilotSection'],
  Privacy: ['PrivacySection', 'PrivateOperatorSection'],
  Extensions: ['ExtensionsSection', 'PermissionsSection'],
  Data: [
    'BackupSection',
    'ArchivedWorkspacesSection',
    'PortabilitySection',
    'PaperclipImportSection',
  ],
  App: ['UpdaterSection', 'RuntimeSection', 'ConcurrencySection'],
};

const scrolledTo: (string | undefined)[] = [];

beforeEach(() => {
  scrolledTo.length = 0;
  Element.prototype.scrollIntoView = function scrollIntoView(this: HTMLElement) {
    scrolledTo.push(this.dataset.settingsSection);
  };
  useAppStore.setState({ settingsFocusSection: null });
});

const activeTab = () =>
  screen.getAllByRole('button').find((tab) => tab.getAttribute('aria-current') === 'page')
    ?.textContent;

describe('Settings tabs', () => {
  it('opens on Providers', () => {
    render(<SettingsView />);
    expect(activeTab()).toBe('Providers');
    expect(screen.getByRole('heading', { name: 'Providers' })).toBeVisible();
  });

  it.each(Object.entries(TAB_CONTENTS))('shows %s with its own sections only', async (tab, own) => {
    render(<SettingsView />);
    await userEvent.setup().click(screen.getByRole('button', { name: tab }));
    for (const [name, sections] of Object.entries(TAB_CONTENTS)) {
      for (const section of sections) {
        if (name === tab) expect(screen.getByText(section)).toBeVisible();
        else expect(screen.queryByText(section)).toBeNull();
      }
    }
    expect(own.length).toBeGreaterThan(0);
  });

  it('has a tab for every section list, and no other', () => {
    expect(SETTINGS_TABS.map(({ label }) => label)).toEqual(Object.keys(TAB_CONTENTS));
  });
});

describe('Settings opened at a section', () => {
  it.each(Object.keys(SECTION_TAB) as SettingsSectionFocus[])(
    'opens the tab that holds %s and scrolls to it',
    async (section) => {
      useAppStore.setState({ settingsFocusSection: section });
      render(<SettingsView />);
      expect(scrolledTo).toEqual([section]);
      await waitFor(() => expect(useAppStore.getState().settingsFocusSection).toBeNull());
    },
  );

  it('switches tab when a section is asked for while Settings is open', async () => {
    render(<SettingsView />);
    act(() => useAppStore.setState({ settingsFocusSection: 'portability' }));
    expect(activeTab()).toBe('Data');
    expect(scrolledTo).toEqual(['portability']);
  });

  it('lets the operator leave the section again', async () => {
    useAppStore.setState({ settingsFocusSection: 'memory' });
    render(<SettingsView />);
    await waitFor(() => expect(useAppStore.getState().settingsFocusSection).toBeNull());
    await userEvent.setup().click(screen.getByRole('button', { name: 'App' }));
    expect(activeTab()).toBe('App');
  });
});
