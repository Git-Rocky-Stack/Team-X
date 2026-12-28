import type { UserGuideRole } from '@team-x/shared-types';

import type {
  ActiveView,
  AutonomySubview,
  DashboardSubview,
  ProjectsSubview,
  SettingsSectionFocus,
  TelemetrySubview,
} from '@/store/app-store.js';

export type GuidePriority = 'core' | 'recommended' | 'advanced';
/** `auto` fills in from the workspace, `jump` when its place is opened, `manual` by hand. */
export type GuideTaskKind = 'auto' | 'manual' | 'jump';
export type GuideAutoRule =
  | 'provider-enabled'
  | 'employee-exists'
  | 'extension-installed'
  | 'authority-reviewed';

export interface GuideSignals {
  hasEnabledProvider: boolean;
  hasEmployees: boolean;
  hasExtensions: boolean;
  hasAuthorityActivity: boolean;
}

export type GuideBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'bullets'; items: string[] }
  /** Things to do in this order. */
  | { kind: 'steps'; items: string[] }
  /** Names a person meets in the app, each with what it is. */
  | { kind: 'terms'; items: { term: string; text: string }[] }
  | { kind: 'callout'; tone?: 'default' | 'warning'; title: string; text: string };

/** A place the guide can take someone. */
export type GuideAction = { id: string; label: string } & (
  | {
      kind: 'view';
      view: ActiveView;
      dashboardSubview?: DashboardSubview;
      projectsSubview?: ProjectsSubview;
      telemetrySubview?: TelemetrySubview;
      autonomySubview?: AutonomySubview;
    }
  | { kind: 'settings'; section: SettingsSectionFocus }
  | { kind: 'hire'; view?: ActiveView }
);

export interface GuideTask {
  id: string;
  title: string;
  description: string;
  roles: UserGuideRole[];
  priority: GuidePriority;
  kind: GuideTaskKind;
  actionId?: string;
  autoRule?: GuideAutoRule;
}

export interface GuideSection {
  id: string;
  title: string;
  summary: string;
  category: string;
  roles: UserGuideRole[];
  blocks: GuideBlock[];
  taskIds: string[];
  actionIds?: string[];
}
