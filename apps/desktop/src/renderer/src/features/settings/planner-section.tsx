import {
  PLANNER_APPROVAL_LEVELS,
  PLANNER_SETTINGS_CLAMPS,
  type PlannerApprovalLevel,
} from '@team-x/shared-types';

import { NumberSetting, SelectSetting, SettingRows } from './setting-row.js';
import { SettingsPlate } from './settings-plate.js';
import { useSettingsDraft } from './use-settings-draft.js';

import { usePlannerSettings, useSetPlanner } from '@/hooks/use-settings.js';

const LEVEL_LABELS: Record<PlannerApprovalLevel, string> = {
  officer: 'Officers',
  'senior-management': 'Senior management',
  management: 'Management',
  supervisor: 'Supervisors',
  lead: 'Leads',
};

const LEVEL_OPTIONS = PLANNER_APPROVAL_LEVELS.map((value) => ({
  value,
  label: LEVEL_LABELS[value],
}));

const { maxTickets, maxDepth, escalationThreshold } = PLANNER_SETTINGS_CLAMPS;

/** Limits on the plans employees write: how large, how deep, by whom. */
export function PlannerSection() {
  const settingsQuery = usePlannerSettings();
  const saveSettings = useSetPlanner();
  const { values, set } = useSettingsDraft(settingsQuery.data, saveSettings.mutateAsync);

  return (
    <SettingsPlate
      title="Task planning"
      query={settingsQuery}
      values={values}
      saves={[saveSettings]}
    >
      {(settings) => (
        <SettingRows>
          <SelectSetting
            id="planner-approval-level"
            label="Who may plan"
            hint="Employees below this level cannot break a project into tickets."
            value={settings.approvalLevel}
            options={LEVEL_OPTIONS}
            onSave={(next) => set('approvalLevel', next)}
          />
          <NumberSetting
            id="planner-max-tickets"
            label="Tickets per plan"
            hint={`${maxTickets.min} to ${maxTickets.max}, normally ${maxTickets.default}.`}
            value={settings.maxTickets}
            min={maxTickets.min}
            max={maxTickets.max}
            onSave={(next) => set('maxTickets', next)}
          />
          <NumberSetting
            id="planner-max-depth"
            label="Levels of subtasks"
            hint={`More levels make smaller tickets. ${maxDepth.min} to ${maxDepth.max}, normally ${maxDepth.default}.`}
            value={settings.maxDepth}
            min={maxDepth.min}
            max={maxDepth.max}
            onSave={(next) => set('maxDepth', next)}
          />
          <NumberSetting
            id="planner-escalation-threshold"
            label="Failures before escalating"
            hint={`Failed hand-offs or reviews in a row. ${escalationThreshold.min} to ${escalationThreshold.max}, normally ${escalationThreshold.default}.`}
            value={settings.escalationThreshold}
            min={escalationThreshold.min}
            max={escalationThreshold.max}
            onSave={(next) => set('escalationThreshold', next)}
          />
        </SettingRows>
      )}
    </SettingsPlate>
  );
}
