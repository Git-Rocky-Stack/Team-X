import type { SettingsSectionFocus } from '@/store/app-store.js';

export type SettingsTab = 'providers' | 'agents' | 'privacy' | 'extensions' | 'data' | 'app';

/** Tab order: what an operator changes most comes first. */
export const SETTINGS_TABS: readonly { value: SettingsTab; label: string; description: string }[] =
  [
    {
      value: 'providers',
      label: 'Providers',
      description: 'What employees run on, and how they find context.',
    },
    {
      value: 'agents',
      label: 'Agents',
      description: 'Limits for the work employees do on their own.',
    },
    {
      value: 'privacy',
      label: 'Privacy',
      description: 'What may leave this machine, and who may reach the workspace.',
    },
    {
      value: 'extensions',
      label: 'Extensions',
      description: 'Skills and MCP servers, and what they are allowed to touch.',
    },
    {
      value: 'data',
      label: 'Data',
      description: 'Backups, and moving whole workspaces in and out.',
    },
    {
      value: 'app',
      label: 'App',
      description: 'Updates, and how hard Team-X works this machine.',
    },
  ];

/** Which tab holds each section another view can open (`openSettingsSection`). */
export const SECTION_TAB: Record<SettingsSectionFocus, SettingsTab> = {
  providers: 'providers',
  'enhanced-ai': 'providers',
  memory: 'agents',
  extensions: 'extensions',
  portability: 'data',
};
