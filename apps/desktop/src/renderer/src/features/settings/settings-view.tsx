import { type ReactNode, useEffect, useState } from 'react';

import { AgenticSection } from './agentic-section.js';
import { ArchivedWorkspacesSection } from './archived-workspaces-section.js';
import { BackupSection } from './backup-section.js';
import { ConcurrencySection } from './concurrency-section.js';
import { CopilotSection } from './copilot-section.js';
import { EnhancedAiSection } from './enhanced-ai-section.js';
import { ExtensionsSection } from './extensions-section.js';
import { MemorySection } from './memory-section.js';
import { PaperclipImportSection } from './paperclip-import-section.js';
import { PermissionsSection } from './permissions-section.js';
import { PlannerSection } from './planner-section.js';
import { PortabilitySection } from './portability-section.js';
import { PrivacySection } from './privacy-section.js';
import { PrivateOperatorSection } from './private-operator-section.js';
import { ProvidersSection } from './providers-section.js';
import { RagSection } from './rag-section.js';
import { RuntimeSection } from './runtime-section.js';
import { SECTION_TAB, SETTINGS_TABS, type SettingsTab } from './settings-tabs.js';
import { UpdaterSection } from './updater-section.js';

import { SubTabs, ViewHeader } from '@/components/console/index.js';
import { ErrorBoundary } from '@/components/error-boundary.js';
import { useAppStore } from '@/store/app-store.js';

/** Long enough for the tab's plates to take their height before the target is dropped. */
const FOCUS_SETTLE_MS = 120;

export function SettingsView() {
  const focusSection = useAppStore((state) => state.settingsFocusSection);
  const setFocusSection = useAppStore((state) => state.setSettingsFocusSection);
  const [tab, setTab] = useState<SettingsTab>(
    focusSection ? SECTION_TAB[focusSection] : 'providers',
  );
  const targetTab = focusSection ? SECTION_TAB[focusSection] : null;
  // Switched while rendering, so the section is already there when the effect looks for it.
  if (targetTab && targetTab !== tab) setTab(targetTab);
  const current = SETTINGS_TABS.find((entry) => entry.value === tab);

  useEffect(() => {
    if (!focusSection) return;
    const target = document.querySelector<HTMLElement>(`[data-settings-section="${focusSection}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const timer = window.setTimeout(() => setFocusSection(null), FOCUS_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [focusSection, setFocusSection]);

  return (
    <div className="rack">
      <SubTabs tabs={SETTINGS_TABS} value={tab} onChange={setTab} label="Settings" />
      <ViewHeader title={current?.label ?? 'Settings'} description={current?.description} />
      {TAB_SECTIONS[tab]}
    </div>
  );
}

function Section({
  name,
  children,
  ...props
}: { name: string; children: ReactNode; 'data-settings-section'?: string }) {
  return (
    <div className="rack scroll-mt-14 empty:hidden" {...props}>
      <ErrorBoundary componentName={name}>{children}</ErrorBoundary>
    </div>
  );
}

const TAB_SECTIONS: Record<SettingsTab, ReactNode> = {
  providers: (
    <>
      <Section name="ProvidersSection" data-settings-section="providers">
        <ProvidersSection />
      </Section>
      <Section name="RagSection">
        <RagSection />
      </Section>
      <Section name="EnhancedAiSection" data-settings-section="enhanced-ai">
        <EnhancedAiSection />
      </Section>
    </>
  ),
  agents: (
    <>
      <Section name="AgenticSection">
        <AgenticSection />
      </Section>
      <Section name="PlannerSection">
        <PlannerSection />
      </Section>
      <Section name="MemorySection" data-settings-section="memory">
        <MemorySection />
      </Section>
      <Section name="CopilotSection">
        <CopilotSection />
      </Section>
    </>
  ),
  privacy: (
    <>
      <Section name="PrivacySection">
        <PrivacySection />
      </Section>
      <Section name="PrivateOperatorSection" data-settings-section="private-operator">
        <PrivateOperatorSection />
      </Section>
    </>
  ),
  extensions: (
    <>
      <Section name="ExtensionsSection" data-settings-section="extensions">
        <ExtensionsSection />
      </Section>
      <Section name="PermissionsSection">
        <PermissionsSection />
      </Section>
    </>
  ),
  data: (
    <>
      <Section name="BackupSection">
        <BackupSection />
      </Section>
      <Section name="ArchivedWorkspacesSection">
        <ArchivedWorkspacesSection />
      </Section>
      <Section name="PortabilitySection" data-settings-section="portability">
        <PortabilitySection />
      </Section>
      <Section name="PaperclipImportSection" data-settings-section="paperclip">
        <PaperclipImportSection />
      </Section>
    </>
  ),
  app: (
    <>
      <Section name="UpdaterSection">
        <UpdaterSection />
      </Section>
      <Section name="RuntimeSection">
        <RuntimeSection />
      </Section>
      <Section name="ConcurrencySection">
        <ConcurrencySection />
      </Section>
    </>
  ),
};
