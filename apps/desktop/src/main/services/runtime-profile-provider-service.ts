import type { LookupAddress } from 'node:dns';

import type { ProviderStreamFn } from '@team-x/provider-router';
import type { PrivacyTier, RuntimeProfile } from '@team-x/shared-types';

import type { EmployeeRow } from '../db/repos/employees.js';

import { unusableRuntime } from './chosen-provider.js';
import type { ExternalRuntimeAdapters } from './external-runtime-adapters.js';
import { nonLocalHostReason } from './local-gguf/local-network.js';
import { PrivacyTierViolationError, exceedsPrivacyTier } from './privacy-guard.js';
import type { ModelInstead, ProviderFactory } from './provider-factory.js';
import type { RuntimeProfilesService } from './runtime-profiles-service.js';

/** How the refusal message names each external runtime kind. */
const RUNTIME_KIND_LABEL: Record<string, string> = {
  codex: 'Codex',
  'claude-code': 'Claude Code',
  cursor: 'Cursor',
  bash: 'command',
  http: 'HTTP',
};

const HTTP_LOCAL_RULE =
  'An HTTP runtime counts as Local only when its URL is loopback, an RFC1918 / link-local address, or a .local / bare LAN hostname that resolves only to such addresses.';

function getOptionalString(
  config: Record<string, unknown> | null | undefined,
  key: string,
): string | null {
  const value = config?.[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface RuntimeProfileProviderServiceDeps {
  runtimeProfilesService: RuntimeProfilesService;
  providerFactory: ProviderFactory;
  externalRuntimeAdapters: ExternalRuntimeAdapters;
  /**
   * Settings → Privacy's max tier, read on every resolution. When present, an
   * external runtime above it is refused with a `PrivacyTierViolationError`
   * (Team-X-internal profiles are checked by the provider factory). Absent =
   * no enforcement.
   */
  getMaxPrivacyTier?: () => PrivacyTier;
  /** DNS resolver for HTTP runtimes on a bare LAN name; defaults to the OS resolver. */
  lookup?: (hostname: string, options: { all: true }) => Promise<LookupAddress[]>;
}

/**
 * The privacy tier an external runtime profile runs at, and why. Errs toward
 * the least private tier whenever locality cannot be shown:
 *
 *   - Codex, Claude Code and Cursor send prompts to their vendors' clouds,
 *     whether launched as a command or reached through an endpoint URL.
 *   - A command runtime can send data anywhere; Team-X cannot see where.
 *   - An HTTP runtime is Local only when its host is provably on the local
 *     network (the same rule Local model endpoints follow).
 */
async function classifyRuntimeTier(
  profile: RuntimeProfile,
  lookup: RuntimeProfileProviderServiceDeps['lookup'],
): Promise<{ tier: PrivacyTier; reason: string; message?: string }> {
  switch (profile.kind) {
    case 'http': {
      const raw = getOptionalString(profile.config, 'baseUrl') ?? '';
      const url = URL.canParse(raw) ? new URL(raw) : null;
      if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
        // No limit lets a request go there, so the message does not speak of one.
        return {
          tier: 'proprietary-cloud',
          reason: '',
          message: `Team-X cannot read the address of ${profile.name}, so this request was not sent. In Autonomy, Runtimes, give it a Base URL that starts with http:// or https://.`,
        };
      }
      const nonLocal = await nonLocalHostReason(url.hostname, {
        ...(lookup ? { lookup } : {}),
        rule: HTTP_LOCAL_RULE,
      });
      return nonLocal === null
        ? { tier: 'local', reason: '' }
        : { tier: 'proprietary-cloud', reason: nonLocal };
    }
    case 'bash':
      return {
        tier: 'proprietary-cloud',
        reason:
          'A command runtime can send data to any service, so Team-X cannot confirm it stays local.',
      };
    default:
      return {
        tier: 'proprietary-cloud',
        reason: `${RUNTIME_KIND_LABEL[profile.kind] ?? profile.kind} sends prompts to its vendor's cloud service.`,
      };
  }
}

/** What a runtime without an adapter lacks, in the words of its form under Autonomy, Runtimes. */
function lackOf({ kind }: RuntimeProfile): [problem: string, remedy: string] {
  switch (kind) {
    case 'bash':
      return ['has no command', 'Enter one'];
    case 'http':
      return ['has no Base URL', 'Enter one'];
    case 'codex':
    case 'claude-code':
    case 'cursor':
      return ['has no command and no endpoint URL', 'Enter one of them'];
    default:
      return ['is of a kind that Team-X does not know', 'Choose another kind'];
  }
}

export interface RuntimeProfileProviderService {
  /**
   * The runtime that was chosen for an employee, or their provider when none was. A runtime
   * outside Team-X that is off or not set up stops the work: their provider may be a company
   * that this work was never meant for. `instead` counts for work inside Team-X: a runtime
   * outside it picks its own model.
   */
  resolveForEmployee(
    employee: EmployeeRow,
    instead?: ModelInstead,
  ): Promise<{
    providerName: string;
    providerKind?: string;
    model: string;
    stream: ProviderStreamFn;
    /** The profile the employee is bound to, whose budget pays for what goes through this. */
    runtimeProfileId: string | null;
  }>;
}

export function createRuntimeProfileProviderService(
  deps: RuntimeProfileProviderServiceDeps,
): RuntimeProfileProviderService {
  const { runtimeProfilesService, providerFactory, externalRuntimeAdapters, getMaxPrivacyTier } =
    deps;

  /**
   * Refuse `profile` when it runs above Settings → Privacy's max tier. Runs
   * after the adapter is built (building starts nothing — the stream is lazy)
   * and before it is handed to the orchestrator, so a refused runtime is
   * never spawned or called. The adapter asks again when the work goes out,
   * because the limit can be lowered in between.
   */
  async function assertRuntimeAllowed(profile: RuntimeProfile): Promise<void> {
    if (getMaxPrivacyTier === undefined) return;
    const maxTier = getMaxPrivacyTier();
    // Every classification is at or below proprietary-cloud; skip the DNS
    // lookup when even that is allowed.
    if (!exceedsPrivacyTier({ privacyTier: 'proprietary-cloud' }, maxTier)) return;
    const { tier, reason, message } = await classifyRuntimeTier(profile, deps.lookup);
    if (!exceedsPrivacyTier({ privacyTier: tier }, maxTier)) return;
    throw new PrivacyTierViolationError({
      provider: { id: profile.id, name: profile.name, privacyTier: tier },
      model: RUNTIME_KIND_LABEL[profile.kind] ?? profile.kind,
      maxTier,
      remedyScope: 'employee',
      purpose: 'runtime',
      reason,
      ...(message ? { message } : {}),
    });
  }

  async function resolveThrough(
    profile: RuntimeProfile | null,
    employee: EmployeeRow,
    instead?: ModelInstead,
  ) {
    if (!profile) return providerFactory.resolveForEmployee(employee, instead);

    const { name } = profile;
    if (profile.kind === 'teamx-internal') {
      // One that is off only takes back what it sets: the work stays in Team-X.
      if (!profile.enabled) return providerFactory.resolveForEmployee(employee, instead);
      const providerId = getOptionalString(profile.config, 'providerId');
      const model = getOptionalString(profile.config, 'model');
      const place = `for ${name} in Autonomy, Runtimes`;
      const choice = instead ?? (model ? { model, modelSetting: `model ${place}` } : undefined);
      return providerId
        ? providerFactory.create({ providerId, chosenAt: place, ...choice })
        : providerFactory.resolveForEmployee(employee, choice);
    }

    if (!profile.enabled) {
      throw unusableRuntime(`The runtime ${name} is switched off`, 'Switch it on', employee.name);
    }

    // When cloud is not allowed, whatever runs must stay on the LAN at the
    // socket, not just at classification time (see local-network-fetch.ts).
    const checkPrivacy = async () => {
      await assertRuntimeAllowed(profile);
      const localOnly =
        getMaxPrivacyTier !== undefined &&
        exceedsPrivacyTier({ privacyTier: 'proprietary-cloud' }, getMaxPrivacyTier());
      return { localOnly };
    };
    const adapted = externalRuntimeAdapters.createResolvedProvider({
      employee,
      profile,
      checkPrivacy,
    });
    if (!adapted) {
      const [problem, remedy] = lackOf(profile);
      throw unusableRuntime(`The runtime ${name} ${problem}`, remedy, employee.name);
    }
    await assertRuntimeAllowed(profile);
    return adapted;
  }

  return {
    async resolveForEmployee(employee, instead) {
      const profile = runtimeProfilesService.getProfileForEmployee(employee.id);
      const resolved = await resolveThrough(profile, employee, instead);
      return { ...resolved, runtimeProfileId: profile?.id ?? null };
    },
  };
}
