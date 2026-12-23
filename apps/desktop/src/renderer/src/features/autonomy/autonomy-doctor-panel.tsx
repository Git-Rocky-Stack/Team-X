import type {
  AutonomyDoctorCheck,
  AutonomyDoctorFinding,
  AutonomyDoctorFindingSeverity,
} from '@team-x/shared-types';

import { DOCTOR_CHECKS } from './doctor-checks.js';
import { LoadError } from './load-error.js';

import { Lamp, type LampTone, Plate, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import { useAutonomyDoctor } from '@/hooks/use-autonomy-doctor.js';
import { formatRelative, plural } from '@/lib/format.js';

const SEVERITY: Record<AutonomyDoctorFindingSeverity, { label: string; tone: LampTone }> = {
  blocked: { label: 'Fix first', tone: 'fault' },
  warning: { label: 'Look into', tone: 'hold' },
  info: { label: 'Note', tone: 'off' },
};

/** Refs mix database ids with paths and config keys. Only the second kind means anything to a person. */
const isReadableRef = (ref: string) => /[\\/.]/.test(ref);

function FindingRow({ finding }: { finding: AutonomyDoctorFinding }) {
  const severity = SEVERITY[finding.severity];
  const refs = finding.refs.filter(isReadableRef);
  return (
    <div className="display-row items-start py-3" data-autonomy-doctor-finding={finding.id}>
      <div className="min-w-0 max-w-[80ch] flex-1 space-y-1">
        <p className="text-body-strong">{finding.title}</p>
        <p className="text-body-sm text-muted-foreground">{finding.detail}</p>
        {finding.action ? <p className="text-body-sm">{finding.action}</p> : null}
        {refs.map((ref) => (
          <p key={ref} className="break-all text-code-sm text-muted-foreground">
            {ref}
          </p>
        ))}
      </div>
      <Lamp label={severity.label} tone={severity.tone} className="ml-auto shrink-0" />
    </div>
  );
}

function CheckFindings({ check }: { check: AutonomyDoctorCheck }) {
  return (
    <section className="space-y-2" data-autonomy-doctor-check={check.id}>
      <h3 className="text-silk text-muted-foreground">{DOCTOR_CHECKS[check.id].label}</h3>
      <div className="glass divide-y divide-hairline">
        {check.findings.map((finding) => (
          <FindingRow key={finding.id} finding={finding} />
        ))}
      </div>
    </section>
  );
}

export function AutonomyDoctorPanel({ companyId }: { companyId: string }) {
  const doctor = useAutonomyDoctor(companyId);

  if (doctor.isLoading) return <ViewState state="loading" title="Running the checks" />;
  if (!doctor.data) {
    return (
      <LoadError
        title="The checks could not run"
        error={doctor.error}
        onRetry={() => void doctor.refetch()}
      />
    );
  }

  const { checks, generatedAt } = doctor.data;
  const reporting = checks.filter((check) => check.findings.length > 0);
  const clear = checks.filter((check) => check.findings.length === 0);
  const findingCount = reporting.reduce((sum, check) => sum + check.findings.length, 0);

  const controls = (
    <>
      <span className="text-caption text-muted-foreground">
        Checked {formatRelative(generatedAt).toLowerCase()}
      </span>
      <Button size="xs" disabled={doctor.isFetching} onClick={() => void doctor.refetch()}>
        {doctor.isFetching ? 'Checking…' : 'Check Again'}
      </Button>
    </>
  );

  return (
    <div className="rack" data-autonomy-doctor-panel="">
      {reporting.length > 0 ? (
        <Plate
          title="Findings"
          note={plural(findingCount, 'finding')}
          action={controls}
          bodyClassName="space-y-4"
        >
          {/* A failed rerun leaves the last report up, so it has to say so. */}
          <FormError error={doctor.error} />
          {reporting.map((check) => (
            <CheckFindings key={check.id} check={check} />
          ))}
        </Plate>
      ) : null}
      {clear.length > 0 ? (
        <Plate
          title="Passed"
          note={`${clear.length} of ${checks.length}`}
          action={reporting.length === 0 ? controls : undefined}
          bodyClassName="space-y-4"
        >
          {reporting.length === 0 ? <FormError error={doctor.error} /> : null}
          <div className="glass divide-y divide-hairline">
            {clear.map((check) => (
              <div key={check.id} className="display-row" data-autonomy-doctor-check={check.id}>
                <span className="w-40 shrink-0 text-body-sm">{DOCTOR_CHECKS[check.id].label}</span>
                <span className="min-w-0 flex-1 text-body-sm text-muted-foreground">
                  {DOCTOR_CHECKS[check.id].clear}
                </span>
                <Lamp label="Clear" tone="go" />
              </div>
            ))}
          </div>
        </Plate>
      ) : null}
    </div>
  );
}
