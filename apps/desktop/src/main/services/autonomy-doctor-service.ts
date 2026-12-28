/** Runs the checks of Autonomy, Doctor and adds up their results. */

import { existsSync } from 'node:fs';

import type {
  AutonomyDoctorCheck,
  AutonomyDoctorCheckId,
  AutonomyDoctorFinding,
  AutonomyDoctorReport,
  AutonomyDoctorStatus,
} from '@team-x/shared-types';

import {
  type AutonomyDoctorServiceDeps,
  DOCTOR_CHECKS,
  type DoctorContext,
  makeFinding,
} from './autonomy-doctor-checks.js';

const CHECK_IDS = Object.keys(DOCTOR_CHECKS) as AutonomyDoctorCheckId[];

function worstStatus(statuses: readonly AutonomyDoctorStatus[]): AutonomyDoctorStatus {
  if (statuses.includes('blocked')) return 'blocked';
  return statuses.includes('warning') ? 'warning' : 'ok';
}

function statusOf(findings: readonly AutonomyDoctorFinding[]): AutonomyDoctorStatus {
  return worstStatus(findings.map(({ severity }) => (severity === 'info' ? 'ok' : severity)));
}

/** A check that throws becomes a finding, so the others are still reported. */
async function runCheck(
  id: AutonomyDoctorCheckId,
  ctx: DoctorContext,
): Promise<AutonomyDoctorCheck> {
  let findings: AutonomyDoctorFinding[];
  try {
    findings = await DOCTOR_CHECKS[id](ctx);
  } catch (error) {
    findings = [
      makeFinding({
        id: `${id}.exception`,
        severity: 'blocked',
        title: 'This check could not run',
        detail: error instanceof Error ? error.message : String(error),
        action: 'Check again. If it keeps failing, the log of the main process says why.',
      }),
    ];
  }
  return { id, status: statusOf(findings), checkedAt: ctx.now, findings };
}

export function createAutonomyDoctorService(deps: AutonomyDoctorServiceDeps) {
  return {
    async run({ companyId }: { companyId: string }): Promise<AutonomyDoctorReport> {
      const ctx: DoctorContext = {
        deps,
        companyId,
        now: (deps.now ?? Date.now)(),
        pathExists: deps.pathExists ?? existsSync,
        profiles: deps.runtimeProfilesService.list(companyId),
        snapshot: deps.runtimeOperationsService.snapshot(companyId),
      };
      const checks = await Promise.all(CHECK_IDS.map((id) => runCheck(id, ctx)));
      const withStatus = (status: AutonomyDoctorStatus) =>
        checks.filter((check) => check.status === status).length;

      return {
        companyId,
        generatedAt: ctx.now,
        status: worstStatus(checks.map((check) => check.status)),
        checks,
        totals: {
          ok: withStatus('ok'),
          warning: withStatus('warning'),
          blocked: withStatus('blocked'),
          findingCount: checks.reduce((total, check) => total + check.findings.length, 0),
        },
      };
    },
  };
}

export type AutonomyDoctorService = ReturnType<typeof createAutonomyDoctorService>;
