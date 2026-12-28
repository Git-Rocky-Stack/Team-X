import {
  PRIVATE_OPERATOR_ACCESS_MODES,
  type PrivateOperatorAccessAction,
  type PrivateOperatorAccessMode,
  type PrivateOperatorAccessPlan,
  type PrivateOperatorAccessStatus,
} from '@team-x/shared-types';
import { useState } from 'react';

import { SettingRow, SettingRows } from './setting-row.js';

import { Lamp, type LampTone, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import { usePrivateOperatorPlan } from '@/hooks/use-private-operator.js';
import { errorMessage } from '@/lib/errors.js';
import { humanize } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

const MODES: Record<PrivateOperatorAccessMode, { label: string; hint: string }> = {
  localhost: {
    label: 'This machine',
    hint: 'Never leaves this machine. The only choice under which secrets could be changed.',
  },
  tailscale: {
    label: 'Tailscale',
    hint: 'Through your private network, which decides which devices may connect.',
  },
  'hosted-bridge': {
    label: 'Hosted bridge',
    hint: 'Read only. Starting runtimes and changing secrets stay on this machine.',
  },
};

const MODE_OPTIONS = PRIVATE_OPERATOR_ACCESS_MODES.map((value) => ({
  value,
  label: MODES[value].label,
}));

const STATUS: Record<PrivateOperatorAccessStatus, { label: string; tone: LampTone }> = {
  ready: { label: 'Ready', tone: 'go' },
  warning: { label: 'Partly allowed', tone: 'hold' },
  blocked: { label: 'Blocked', tone: 'fault' },
};

const ACTIONS: Record<PrivateOperatorAccessAction, string> = {
  'mission-control.read': 'Read Mission Control',
  'runtime.read': 'Read runtimes',
  'tickets.read': 'Read tickets',
  'artifacts.read': 'Read artifacts',
  'approvals.review': 'Review approvals',
  'runtime.launch': 'Start runtimes',
  'secrets.write': 'Change secrets',
};

/**
 * What another device could do with this workspace, and why. A record, not a
 * switch: the main process works it out from operator membership, and nothing
 * here opens a connection. Refusals are listed beside permissions, since one
 * left out would read as a feature that does not exist.
 */
export function PrivateOperatorSection() {
  const companyId = useAppStore((state) => state.companyId);
  const [mode, setMode] = useState<PrivateOperatorAccessMode>('localhost');
  const planQuery = usePrivateOperatorPlan(companyId, { mode });
  const plan = planQuery.data;

  if (!companyId) {
    return (
      <Plate title="Remote access">
        <SubviewState
          state="empty"
          title="Select a workspace"
          description="Remote access is worked out for one workspace at a time."
          testId="private-operator-empty"
        />
      </Plate>
    );
  }

  return (
    <>
      <Plate
        title="Remote access"
        action={
          plan ? (
            <span data-private-operator-status="">
              <Lamp {...STATUS[plan.status]} />
            </span>
          ) : null
        }
        bodyClassName="space-y-4"
        data-settings-private-operator=""
      >
        <p className="max-w-[72ch] text-body-sm text-muted-foreground">
          See what another device would be allowed to do here. Choosing an option only previews it:
          no connection is opened.
        </p>
        <RadioPads
          label="Reached through"
          options={MODE_OPTIONS}
          value={mode}
          onChange={setMode}
          hint={MODES[mode].hint}
        />
        {plan ? (
          <PlanSummary plan={plan} />
        ) : planQuery.isError ? (
          <SubviewState
            state="error"
            title="The access plan could not be computed"
            description={`${errorMessage(planQuery.error)} Nothing was exposed.`}
            action={
              <Button size="xs" variant="outline" onClick={() => void planQuery.refetch()}>
                Retry
              </Button>
            }
            testId="private-operator-error"
          />
        ) : (
          <SubviewState state="loading" title="Working out what is allowed" />
        )}
      </Plate>
      {plan ? <PlanDetail plan={plan} /> : null}
    </>
  );
}

function PlanSummary({ plan }: { plan: PrivateOperatorAccessPlan }) {
  return (
    <>
      {plan.warnings.length > 0 ? (
        <ul className="space-y-1 text-body-sm text-fault" data-private-operator-warnings="">
          {plan.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
      <dl className="flex flex-wrap gap-x-12 gap-y-4">
        {[
          { term: 'Listens on', value: `${plan.bindHost}:${plan.port}` },
          { term: 'Open to', value: 'This machine only' },
          { term: 'Role', value: plan.operatorRole ? humanize(plan.operatorRole) : 'No operator' },
        ].map(({ term, value }) => (
          <div key={term} className="space-y-1">
            <dt className="text-silk text-muted-foreground">{term}</dt>
            <dd className="text-code">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function PlanDetail({ plan }: { plan: PrivateOperatorAccessPlan }) {
  return (
    <>
      <Plate title="What it allows">
        <SettingRows>
          {[...plan.allowedActions, ...plan.blockedActions].map((decision) => (
            <SettingRow
              key={decision.action}
              label={ACTIONS[decision.action] ?? decision.action}
              hint={decision.reason}
            >
              <Lamp
                label={decision.allowed ? 'Allowed' : 'Blocked'}
                tone={decision.allowed ? 'go' : 'off'}
              />
            </SettingRow>
          ))}
        </SettingRows>
      </Plate>
      <Plate title="Before you open it" bodyClassName="grid gap-6 xl:grid-cols-2">
        <div className="space-y-2">
          <h3 className="text-body-strong">Rules that always hold</h3>
          <ul
            className="space-y-2 text-body-sm text-muted-foreground"
            data-private-operator-guardrails=""
          >
            {plan.guardrails.map((guardrail) => (
              <li key={guardrail}>{guardrail}</li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <h3 className="text-body-strong">Suggested order</h3>
          <ol className="list-inside list-decimal space-y-2 text-body-sm text-muted-foreground">
            {plan.guidance.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      </Plate>
    </>
  );
}
