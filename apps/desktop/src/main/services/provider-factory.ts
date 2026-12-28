/**
 * Turns a provider and a model, or a whole employee, into a stream the
 * orchestrator can run. This is the only file in the main process that builds
 * adapters from the provider router, so the enabled switch, the stored key and
 * the privacy tier are checked in one place.
 *
 * An employee without a provider that is ready gets the workspace's default,
 * then Anthropic, then the local Ollama: a fresh install without a key runs
 * locally. The model is the employee's, else the provider's, else the one in
 * `DEFAULT_MODEL_BY_KIND`. What a role file prefers is not read here; the
 * system prompt is built where role files are parsed.
 */

import {
  type EmbedAdapter,
  type ProviderStreamFn,
  type StreamMessage,
  makeAnthropicStream,
  makeFireworksStream,
  makeGoogleStream,
  makeGroqStream,
  makeOllamaEmbedAdapter,
  makeOllamaStream,
  makeOpenAICompatStream,
  makeOpenAIEmbedAdapter,
  makeOpenAIStream,
  makeOpenRouterStream,
  makeTogetherStream,
} from '@team-x/provider-router';
import {
  PRIVACY_TIER_PROVIDER_LABEL,
  PRIVACY_TIER_RANK,
  type PrivacyTier,
  type ProviderConfig,
  type ProviderKind,
  exceedsPrivacyTier as exceedsTier,
  isOllamaCloudModel,
  modelPrivacyTier,
} from '@team-x/shared-types';

import { parseCompanySettings } from '../db/json-columns.js';
import type { EmployeeRow } from '../db/repos/employees.js';

import { type OllamaModelLocation, locateOllamaModel } from './ollama-models.js';
import {
  DEFAULT_ANTHROPIC_ID,
  DEFAULT_OLLAMA_LOCAL_ID,
  type ProvidersService,
} from './providers.js';

/**
 * The model for an employee or provider without one of its own: the small, fast
 * and cheap model that each provider recommends and that can use tools. Providers
 * retire these about once a year, so check this list with every release, and add
 * each model to `telemetry-core/src/pricing.json`.
 */
export const DEFAULT_MODEL_BY_KIND: Partial<Record<ProviderKind, string>> = {
  anthropic: 'claude-haiku-5-5',
  ollama: 'llama3.1:8b',
  openai: 'gpt-6-luna',
  google: 'gemini-3.5-flash-lite',
  groq: 'openai/gpt-oss-20b',
  openrouter: 'meta-llama/llama-3.1-8b-instruct',
  together: 'zai-org/GLM-5.3-Flash',
  fireworks: 'accounts/fireworks/models/glm-5p3-flash',
  // custom-openai has no default — the caller must always specify a model
  // because the target endpoint's model catalog is unknown.
};

type KeyedStreamMaker = (options: {
  apiKey: string;
  model: string;
  baseURL?: string;
}) => ProviderStreamFn;

/** Every kind that is reached with an API key. */
const KEYED_STREAMS: Partial<Record<ProviderKind, KeyedStreamMaker>> = {
  anthropic: makeAnthropicStream,
  openai: makeOpenAIStream,
  google: makeGoogleStream,
  groq: makeGroqStream,
  openrouter: makeOpenRouterStream,
  together: makeTogetherStream,
  fireworks: makeFireworksStream,
  'custom-openai': ({ baseURL = '', ...options }) =>
    makeOpenAICompatStream({ ...options, baseURL }),
};

// -----------------------------------------------------------------------------
// Privacy-tier enforcement
// -----------------------------------------------------------------------------

/** Max-tier names — mirror the Settings → Privacy option labels verbatim. */
const MAX_TIER_LABEL: Record<PrivacyTier, string> = {
  local: 'Local Only',
  'open-source-cloud': 'Open-Source Cloud',
  'proprietary-cloud': 'All Providers',
};

/** What the user can switch to instead, per max tier. */
const ALLOWED_ALTERNATIVE: Record<PrivacyTier, string> = {
  local: 'a local provider (Ollama)',
  'open-source-cloud': 'a local or open-source cloud provider',
  'proprietary-cloud': 'a provider with a recognised privacy tier',
};

/** The way out when the provider is allowed and the model is not, by where the person fixes it. */
const OTHER_MODEL = {
  none: 'Choose a model that runs on your own server',
  employee: 'For this employee, choose a model that runs on your own server',
  retrieval: 'In Settings, Retrieval, choose an embedding model that runs on your own server',
};

function isPrivacyTier(value: string): value is PrivacyTier {
  return Object.hasOwn(PRIVACY_TIER_RANK, value);
}

/**
 * Thrown when Settings → Privacy's max tier forbids the provider a run (or an
 * embedding call) resolved to. The message is user-facing — it reaches the
 * dashboard verbatim through the orchestrator's `work.failed` path — so it
 * names the provider, both tiers, and the two ways out. The structured fields
 * let callers branch without parsing the message.
 */
export class PrivacyTierViolationError extends Error {
  readonly providerId: string;
  readonly providerName: string;
  readonly providerTier: string;
  readonly maxTier: string;

  constructor(args: {
    /** The refused provider — or, for an external runtime profile, its stand-in. */
    provider: Pick<ProviderConfig, 'id' | 'name' | 'privacyTier'>;
    model: string;
    maxTier: string;
    /** Where the user fixes it — the employee (runs) or Settings → Retrieval (embeddings). */
    remedyScope: 'none' | 'employee' | 'retrieval';
    purpose: 'run' | 'embedding' | 'runtime';
    /** Why the provider ranks where it does, when that is not self-evident. */
    reason?: string;
    /** Set when the provider is allowed and this model of it is not: why, in whole sentences. */
    modelReason?: string;
  }) {
    const { provider, model, maxTier } = args;
    const providerTierName = isPrivacyTier(provider.privacyTier)
      ? PRIVACY_TIER_PROVIDER_LABEL[provider.privacyTier]
      : 'Unclassified';
    const maxLabel = isPrivacyTier(maxTier) ? MAX_TIER_LABEL[maxTier] : MAX_TIER_LABEL.local;
    const alternative = isPrivacyTier(maxTier)
      ? ALLOWED_ALTERNATIVE[maxTier]
      : ALLOWED_ALTERNATIVE.local;
    const scope =
      args.remedyScope === 'employee'
        ? ' for this employee'
        : args.remedyScope === 'retrieval'
          ? ' in Settings, Retrieval,'
          : '';
    const subject =
      args.purpose === 'embedding'
        ? 'Embedding provider'
        : args.purpose === 'runtime'
          ? 'Runtime profile'
          : 'Provider';
    const reason = args.reason ? ` ${args.reason}` : '';
    super(
      args.modelReason
        ? `${args.modelReason} Settings, Privacy allows ${maxLabel}, so nothing was sent. ${OTHER_MODEL[args.remedyScope]}, or raise the privacy tier.`
        : `${subject} "${provider.name} (${model})" is ${providerTierName}-tier, but Settings, Privacy allows ${maxLabel}.${reason} Choose ${alternative}${scope} or raise the privacy tier.`,
    );
    this.name = 'PrivacyTierViolationError';
    this.providerId = provider.id;
    this.providerName = provider.name;
    this.providerTier = provider.privacyTier;
    this.maxTier = maxTier;
  }
}

/** `true` when `provider` sits above `maxTier` — the shared, fail-closed rule. */
export function exceedsPrivacyTier(
  provider: Pick<ProviderConfig, 'privacyTier'>,
  maxTier: string,
): boolean {
  return exceedsTier(provider.privacyTier, maxTier);
}

/** A model that is about to get work, and what to say when it may not. */
interface ModelUse {
  provider: ProviderConfig;
  model: string;
  maxTier: string;
  remedyScope: 'none' | 'employee' | 'retrieval';
  purpose: 'run' | 'embedding';
}

/** Refuses a provider above the limit, and a model that its name or address puts above it. */
function assertTierAllows(use: ModelUse): void {
  const { provider, model, maxTier } = use;
  if (exceedsPrivacyTier(provider, maxTier)) throw new PrivacyTierViolationError(use);
  if (!exceedsTier(modelPrivacyTier(provider, model), maxTier)) return;
  const modelReason = !model.trim()
    ? `${provider.name} got no model name, so Team-X cannot tell where it would run.`
    : isOllamaCloudModel(model)
      ? `"${model}" of ${provider.name} counts as a cloud model, because its name says "cloud".`
      : `${provider.name} has the address of Ollama's cloud, so "${model}" does not run on your own server.`;
  throw new PrivacyTierViolationError({ ...use, modelReason });
}

/**
 * The last look before work goes out, for every chat and every embedding. Under Local Only it also
 * asks Ollama where the model runs, because a cloud model can have any name. Without a clear answer
 * nothing goes out.
 */
async function assertMaySend(use: ModelUse, signal?: AbortSignal): Promise<void> {
  assertTierAllows(use);
  const { provider, model, maxTier } = use;
  if (provider.kind !== 'ollama' || !exceedsTier('open-source-cloud', maxTier)) return;
  const location = await locateOllamaModel(provider.baseUrl, model, signal);
  if (location.at === 'server') return;
  throw new PrivacyTierViolationError({
    ...use,
    modelReason: whyNotHere(`"${model}" of ${provider.name}`, location),
  });
}

function whyNotHere(model: string, location: Exclude<OllamaModelLocation, { at: 'server' }>) {
  if (location.at === 'unknown') return `Team-X cannot tell where ${model} runs. ${location.why}`;
  const behind = [location.model, location.host && `at ${location.host}`].filter(Boolean).join(' ');
  return `${model} is a cloud model under another name: ${behind}.`;
}

/**
 * Resolved provider binding returned to the orchestrator. The shape
 * intentionally matches `ResolveProvider`'s return type from
 * `orchestrator/index.ts` so the desktop wiring code can pass
 * `factory.resolveForEmployee` directly to `buildOrchestrator`'s
 * `resolveProvider` slot without an adapter layer.
 */
export interface ResolvedProvider {
  /** Stable id from the providers table — used in telemetry / runs row. */
  providerName: string;
  /** Provider kind from the registry — e.g. ollama, anthropic, openai. */
  providerKind?: ProviderKind;
  /** Model id passed to the underlying SDK. */
  model: string;
  /** Bound stream function the orchestrator drives via `streamAgent`. */
  stream: ProviderStreamFn;
}

/**
 * Narrow secrets-reading surface the factory needs from the
 * `SecretsStore`. Declared as its own interface so tests can pass a
 * plain object with a single `getApiKey` method without satisfying the
 * full keychain class. The production `SecretsStore` structurally
 * satisfies it via TypeScript's structural typing.
 */
export interface SecretsReader {
  getApiKey(providerId: string): Promise<string | null>;
}

export interface ProviderFactoryCompaniesRepo {
  getById(id: string): { settingsJson: string | null } | null;
}

export interface ProviderFactoryDeps {
  providersService: ProvidersService;
  secretsStore: SecretsReader;
  companiesRepo: ProviderFactoryCompaniesRepo;
  /**
   * Settings → Privacy's max tier, read on EVERY resolution so a change
   * applies to the next run without rebuilding the factory. When present,
   * `create` and `resolveForEmployee` refuse a provider above it with a
   * `PrivacyTierViolationError`. Absent = no enforcement (unit suites and
   * ad-hoc factories keep their pre-enforcement behaviour).
   */
  getMaxPrivacyTier?: () => PrivacyTier;
}

export interface ProviderFactory {
  /**
   * Construct a `ResolvedProvider` for an explicit (`providerId`,
   * `model`) pair, for a caller that names the provider: "Test connection"
   * in the settings and Enhanced AI. Throws if:
   *
   *   - the provider id does not exist in the registry,
   *   - the provider is disabled,
   *   - the provider is unconfigured (cloud + no key in keychain),
   *   - the provider kind has no adapter,
   *   - the provider's privacy tier exceeds `getMaxPrivacyTier()`
   *     (`PrivacyTierViolationError`).
   */
  create(args: { providerId: string; model?: string }): Promise<ResolvedProvider>;

  /**
   * Resolve the best provider + model for the given employee. Honors
   * `employee.providerPref` first, then falls back through the
   * default order. Implements the `ResolveProvider` contract from
   * `orchestrator/index.ts` so it can be passed straight to
   * `buildOrchestrator`. The privacy tier is checked against the RESOLVED
   * provider — a disallowed pick is refused, never silently re-routed, so
   * the user learns why their employee did not run.
   */
  resolveForEmployee(employee: EmployeeRow): Promise<ResolvedProvider>;
}

export function createProviderFactory(deps: ProviderFactoryDeps): ProviderFactory {
  const { providersService, secretsStore, companiesRepo, getMaxPrivacyTier } = deps;

  /**
   * The stream of `provider`, unless it or the model sits above Settings → Privacy's
   * max tier. That is checked BEFORE `buildStream`, so a refused provider
   * never has its API key read or an SDK client constructed, and again with
   * every call, because the limit and what a name stands for can change.
   */
  async function buildAllowedStream(
    provider: ProviderConfig,
    model: string,
    remedyScope: 'none' | 'employee',
  ): Promise<ProviderStreamFn> {
    if (getMaxPrivacyTier === undefined) return buildStream(provider, model);
    const use = () =>
      ({ provider, model, maxTier: getMaxPrivacyTier(), remedyScope, purpose: 'run' }) as const;
    assertTierAllows(use());
    const stream = await buildStream(provider, model);
    return async function* (args) {
      await assertMaySend(use(), args.signal);
      yield* stream(args);
    };
  }

  /**
   * The bound stream of a provider. The key is read here, and nowhere earlier, so
   * it never reaches the `ResolvedProvider` that telemetry logs.
   */
  async function buildStream(provider: ProviderConfig, model: string): Promise<ProviderStreamFn> {
    const { baseUrl: baseURL, kind } = provider;
    if (kind === 'ollama') return makeOllamaStream({ model, ...(baseURL ? { baseURL } : {}) });

    const makeStream = KEYED_STREAMS[kind];
    if (!makeStream) throw new Error(`[provider-factory] ${provider.name} is not supported.`);
    const apiKey = await secretsStore.getApiKey(provider.id);
    if (!apiKey) throw new Error(`[provider-factory] ${provider.name} has no API key.`);
    if (kind === 'custom-openai' && !baseURL?.trim()) {
      throw new Error(`[provider-factory] ${provider.name} has no server address.`);
    }
    return makeStream({ apiKey, model, ...(baseURL ? { baseURL } : {}) });
  }

  /**
   * Walk the candidate list and return the first provider that
   * exists AND passes `isConfigured()`. Dedupes the list so the same
   * id never gets checked twice when the employee's preferred id
   * happens to coincide with one of the defaults.
   *
   * Resolution order:
   *   1. employee.providerPref (explicit employee override)
   *   2. company.settings.defaultProviderId (company default)
   *   3. DEFAULT_ANTHROPIC_ID (hardcoded Anthropic fallback)
   *   4. DEFAULT_OLLAMA_LOCAL_ID (hardcoded Ollama fallback)
   */
  async function pickConfigured(
    preferredId: string | null | undefined,
    companyId?: string,
  ): Promise<ProviderConfig> {
    const candidates: string[] = [];
    if (typeof preferredId === 'string' && preferredId.length > 0) {
      candidates.push(preferredId);
    }
    // Check company default provider if companyId is provided
    if (typeof companyId === 'string') {
      const company = companiesRepo.getById(companyId);
      const { defaultProviderId } = parseCompanySettings(company?.settingsJson);
      if (typeof defaultProviderId === 'string' && defaultProviderId.length > 0) {
        candidates.push(defaultProviderId);
      }
    }
    // Explicit choices (employee, company default) are returned even when the
    // privacy tier forbids them, so the caller refuses them by name rather
    // than silently swapping them. The built-in defaults are nobody's choice:
    // one the tier forbids is skipped so an allowed one can serve.
    const explicitCount = candidates.length;
    candidates.push(DEFAULT_ANTHROPIC_ID, DEFAULT_OLLAMA_LOCAL_ID);
    const maxTier = getMaxPrivacyTier?.();
    let skippedForTier: ProviderConfig | null = null;

    const seen = new Set<string>();
    for (const [i, candidateId] of candidates.entries()) {
      if (seen.has(candidateId)) continue;
      seen.add(candidateId);

      const candidate = providersService.get(candidateId);
      if (!candidate) continue;
      if (!candidate.enabled) continue;
      if (!(await providersService.isConfigured(candidateId))) continue;
      if (i >= explicitCount && maxTier !== undefined && exceedsPrivacyTier(candidate, maxTier)) {
        skippedForTier ??= candidate;
        continue;
      }
      return candidate;
    }
    // Nothing allowed is configured: name the default the tier refused,
    // which says more than "no configured provider".
    if (skippedForTier) return skippedForTier;

    throw new Error(
      `[provider-factory] no configured provider found (checked: ${[...seen].join(', ')})`,
    );
  }

  /**
   * The model to run: the one asked for, else the provider's own default, else
   * the default of its kind. A custom server has no default of its kind.
   */
  function defaultModelFor(provider: ProviderConfig, override?: string | null): string {
    if (typeof override === 'string' && override.length > 0) return override;
    if (typeof provider.defaultModel === 'string' && provider.defaultModel.length > 0) {
      return provider.defaultModel;
    }
    const fallback = DEFAULT_MODEL_BY_KIND[provider.kind];
    if (fallback === undefined) {
      throw new Error(
        `[provider-factory] ${provider.name} has no default model. Name one in its settings.`,
      );
    }
    return fallback;
  }

  async function create(args: { providerId: string; model?: string }): Promise<ResolvedProvider> {
    const provider = providersService.get(args.providerId);
    if (!provider) {
      throw new Error(`[provider-factory] provider not found: ${args.providerId}`);
    }
    if (!provider.enabled) {
      throw new Error(`[provider-factory] provider "${args.providerId}" is disabled`);
    }
    if (!(await providersService.isConfigured(args.providerId))) {
      throw new Error(
        `[provider-factory] provider "${args.providerId}" is not configured (no API key in keychain)`,
      );
    }
    const model = defaultModelFor(provider, args.model);
    const stream = await buildAllowedStream(provider, model, 'none');
    return { providerName: provider.id, providerKind: provider.kind, model, stream };
  }

  async function resolveForEmployee(employee: EmployeeRow): Promise<ResolvedProvider> {
    const provider = await pickConfigured(employee.providerPref, employee.companyId);
    const model = defaultModelFor(provider, employee.modelPref);
    const stream = await buildAllowedStream(provider, model, 'employee');
    return { providerName: provider.id, providerKind: provider.kind, model, stream };
  }

  return { create, resolveForEmployee };
}

// -----------------------------------------------------------------------------
// Test-mode provider — canned responses, no network, no keytar.
// -----------------------------------------------------------------------------

/**
 * Canned response the test-mode provider streams when
 * `NODE_ENV === 'test'`. Short, deterministic, recognizable in
 * Playwright assertions and console output. The content is written
 * to sound like a plausible CEO reply so visual QA against the
 * dashboard doesn't look obviously fake.
 */
const TEST_MODE_REPLY = 'Our top priority this week is shipping the Phase 1 demo.';
const TEST_MODE_PROVIDER_NAME = 'test-mode';
const TEST_MODE_MODEL = 'test-canned-v1';

/**
 * Sentinels the test-mode provider recognises inside user messages.
 * Neutral, namespaced strings that no real user would type — so
 * Playwright specs can steer the canned reply without touching the
 * default canned-reply path that smoke / ticket-flow / meeting-flow /
 * vault-backup depend on.
 *
 * - `__ECHO_SYSTEM__`        → the reply is the verbatim system prompt
 *                              (used by `rag-flow.spec.ts` to assert
 *                              on `<message id="...">` trust-fenced RAG
 *                              attributions emitted by formatEvidenceLine).
 * - `__ECHO_TEXT__:<payload>` → the reply is `<payload>` (everything
 *                              after the colon through end-of-line).
 *                              Used to seed the embeddings index with a
 *                              distinctive marker the next turn can
 *                              retrieve.
 */
const TEST_MODE_ECHO_SYSTEM = '__ECHO_SYSTEM__';
const TEST_MODE_ECHO_TEXT = '__ECHO_TEXT__:';

/**
 * Build a `ProviderStreamFn` that yields a canned reply in a handful
 * of delta chunks + a synthetic usage record, with zero latency and
 * zero network calls. Used by `main/index.ts` when
 * `process.env.NODE_ENV === 'test'` so the Playwright E2E smoke test
 * (T49) can boot a real Electron instance, render the dashboard, send
 * a chat message, and verify the streaming + persistence pipeline
 * end-to-end — all without a running LLM server.
 *
 * The chunking mimics real provider behaviour (multiple small deltas
 * rather than one big blob) so the dashboard's token-stream preview
 * and the event bus's `token.delta` fan-out get a realistic exercise.
 *
 * Sentinel steering (M29 T9): when the most recent user message
 * contains `__ECHO_SYSTEM__` the reply is the system prompt verbatim;
 * when it contains `__ECHO_TEXT__:<payload>` the reply is `<payload>`.
 * Both branches fall through to the default canned reply when the
 * sentinel is absent, so every existing spec is unaffected.
 */
function testModeStream(): ProviderStreamFn {
  return async function* testMode(args: Parameters<ProviderStreamFn>[0]) {
    const reply = pickTestModeReply(args.system, args.messages);
    const words = reply.split(' ');
    for (let i = 0; i < words.length; i++) {
      yield { delta: (i > 0 ? ' ' : '') + words[i] };
    }
    yield {
      done: true,
      usage: {
        promptTokens: 42,
        completionTokens: words.length,
      },
    };
  };
}

/**
 * Flatten a `StreamMessage.content` value to its plain-text representation
 * for sentinel-substring inspection. C2 (audit 2026-05-07) native-tool-use
 * messages may carry `StreamContentPart[]` (tool-call / tool-result blocks
 * interleaved with text); test-mode sentinels are only ever typed into chat
 * by a human and therefore only ever live on `text` parts. Tool blocks are
 * dropped so they cannot accidentally trigger a sentinel match.
 */
function extractTextContent(content: StreamMessage['content'] | undefined): string {
  if (content === undefined) return '';
  if (typeof content === 'string') return content;
  return content
    .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
    .map((part) => part.text)
    .join('');
}

/**
 * Inspect the final user message and decide what the test-mode
 * provider should stream back. Pure function so the sentinel-dispatch
 * rules are unit-testable in isolation.
 */
function pickTestModeReply(system: string, messages: ReadonlyArray<StreamMessage>): string {
  // Walk from the end so a follow-up user message wins over an older one.
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m || m.role !== 'user') continue;
    const content = extractTextContent(m.content);
    if (content.includes(TEST_MODE_ECHO_SYSTEM)) {
      // Prefix the system prompt with a stable marker so the spec can
      // distinguish it from the default canned reply without coupling
      // to specific system-prompt wording.
      return `[SYSTEM_ECHO]\n${system}`;
    }
    const echoIdx = content.indexOf(TEST_MODE_ECHO_TEXT);
    if (echoIdx >= 0) {
      const after = content.slice(echoIdx + TEST_MODE_ECHO_TEXT.length);
      // Take the payload up to the next newline (if any) so a multi-
      // paragraph user message still yields a clean reply string.
      const nl = after.indexOf('\n');
      const payload = (nl >= 0 ? after.slice(0, nl) : after).trim();
      if (payload.length > 0) return payload;
    }
    // Only the most recent user message gates sentinel dispatch —
    // break after the first user message we hit.
    break;
  }
  return TEST_MODE_REPLY;
}

/**
 * Return `true` if the process is running in test mode. Centralised
 * so `main/index.ts` and the Playwright boot harness share one check.
 */
export function isTestMode(): boolean {
  return process.env.NODE_ENV === 'test';
}

/**
 * Build a `ResolveProvider` function that always returns the canned
 * test-mode stream regardless of the employee's preferences. Matches
 * the `ResolveProvider` signature from `orchestrator/index.ts` so
 * `main/index.ts` can swap it in with a single ternary.
 */
export function createTestModeResolveProvider(): (
  employee: EmployeeRow,
) => Promise<ResolvedProvider> {
  const stream = testModeStream();
  return async (_employee: EmployeeRow): Promise<ResolvedProvider> => ({
    providerName: TEST_MODE_PROVIDER_NAME,
    model: TEST_MODE_MODEL,
    stream,
  });
}

// -----------------------------------------------------------------------------
// Embedding adapters (Phase 5 — M29 T6)
// -----------------------------------------------------------------------------

/**
 * Narrow reader surface for embedding construction — symmetric with
 * `SecretsReader` above. The production `SecretsStore` structurally
 * satisfies it; tests can pass a plain object with a single method.
 */
export interface EmbedSecretsReader {
  getApiKey(providerId: string): Promise<string | null>;
}

/**
 * Narrow registry surface the embed-adapter builder needs. Kept
 * deliberately tiny so the RAG composition root can pass any object
 * with a `.get(id)` method — the production `ProvidersService` qualifies
 * via structural typing.
 */
export interface EmbedProvidersReader {
  get(id: string): ProviderConfig | null;
}

/**
 * Resolve a provider registry name (e.g. `"ollama-local"`,
 * `"openai"`) to a bound `EmbedAdapter` that the RAG service can drive.
 *
 * Returns `null` when the named provider is missing, disabled, of a
 * non-embedding-capable kind, or when a cloud provider's API key is
 * absent from the keychain. All of these cases mean "RAG cannot run in
 * this configuration" — the caller surfaces that as a no-op and lets
 * the app fall through to its pre-M29 behaviour (invariant #7: zero
 * regression when RAG is off).
 *
 * Only `ollama`, `openai`, and `custom-openai` kinds support embeddings
 * via the Phase 5 adapter surface. Cloud providers require a key; local
 * Ollama does not.
 *
 * Privacy tier: embedding sends the indexed / queried text to the provider,
 * so the same Settings → Privacy rule as `ProviderFactory` applies. When
 * `getMaxPrivacyTier` is passed, the returned adapter re-reads it on EVERY
 * `embed()` call and rejects with `PrivacyTierViolationError` before any
 * text reaches a provider above the tier. Checked per call rather than at
 * build time because the RAG composition root builds the adapter once at
 * boot and keeps it — a build-time check would neither honour a later tier
 * change nor surface a refusal (it would only switch RAG off silently).
 */
export async function buildEmbedAdapter(args: {
  provider: string;
  model: string;
  dimension: number;
  providersService: EmbedProvidersReader;
  secretsStore: EmbedSecretsReader;
  getMaxPrivacyTier?: () => PrivacyTier;
}): Promise<EmbedAdapter | null> {
  const config = args.providersService.get(args.provider);
  if (!config || !config.enabled) return null;

  const adapter = await buildRawEmbedAdapter(config, args);
  const getMaxPrivacyTier = args.getMaxPrivacyTier;
  if (adapter === null || getMaxPrivacyTier === undefined) return adapter;

  return {
    model: adapter.model,
    dimension: adapter.dimension,
    embed: async (texts: string[]): Promise<number[][]> => {
      await assertMaySend({
        provider: config,
        model: args.model,
        maxTier: getMaxPrivacyTier(),
        remedyScope: 'retrieval',
        purpose: 'embedding',
      });
      return adapter.embed(texts);
    },
  };
}

/** Kind→embed-adapter dispatch for `buildEmbedAdapter` (no tier guard). */
async function buildRawEmbedAdapter(
  config: ProviderConfig,
  args: { model: string; dimension: number; secretsStore: EmbedSecretsReader },
): Promise<EmbedAdapter | null> {
  if (config.kind === 'ollama') {
    const opts: { baseURL?: string; model: string; dimension: number } = {
      model: args.model,
      dimension: args.dimension,
    };
    if (config.baseUrl !== undefined) opts.baseURL = config.baseUrl;
    return makeOllamaEmbedAdapter(opts);
  }

  if (config.kind === 'openai' || config.kind === 'custom-openai') {
    const apiKey = await args.secretsStore.getApiKey(config.id);
    if (apiKey === null || apiKey.length === 0) return null;
    const opts: { apiKey: string; model: string; dimension: number; baseURL?: string } = {
      apiKey,
      model: args.model,
      dimension: args.dimension,
    };
    if (config.baseUrl !== undefined) opts.baseURL = config.baseUrl;
    return makeOpenAIEmbedAdapter(opts);
  }

  return null;
}

/**
 * Deterministic fake embed adapter for Playwright E2E — only used
 * when `NODE_ENV === 'test'` AND `TEAM_X_RAG_TEST === '1'`. Generates
 * stable, reproducible vectors from string hashes so the
 * `rag-flow.spec.ts` spec can assert on retrieval without any real
 * embedding provider, any network call, or any keychain lookup.
 *
 * Why this lives here (and not in the spec):
 *
 *   - Invariant #4 (provider-router is the only place that touches
 *     LLM APIs): the embed-adapter interface is the same surface the
 *     real adapters satisfy. The factory is the single seam where
 *     adapters get constructed, so the test adapter belongs alongside
 *     its production siblings.
 *   - Invariant #7 (zero phone-home): the fake adapter makes no
 *     network calls — its output is a pure function of its input. A
 *     Playwright spec can enable RAG end-to-end with zero risk of
 *     leaking out of the test harness.
 *
 * The hash-to-vector mapping uses a rolling 31-multiplier hash (same
 * family as Java's `String.hashCode`) to pick a coordinate per
 * character, then L2-normalises so cosine similarity behaves like a
 * true similarity metric in [-1, 1]. Two strings that share substrings
 * produce partially-overlapping vectors, which is all the spec needs
 * to assert "a message containing the marker is retrieved when the
 * query references the same marker".
 *
 * Phase 5 — M29 T9.
 */
export function makeFakeEmbedAdapter(dimension: number): EmbedAdapter {
  return {
    model: 'test-fake-embed',
    dimension,
    embed: async (texts: string[]): Promise<number[][]> => {
      return texts.map((t) => {
        const vec = new Array<number>(dimension).fill(0);
        let h = 0;
        for (let i = 0; i < t.length; i++) {
          h = (h * 31 + t.charCodeAt(i)) >>> 0;
          const idx = h % dimension;
          vec[idx] = (vec[idx] ?? 0) + 1;
        }
        // L2-normalize so cosine similarity is a true metric.
        let norm = 0;
        for (const v of vec) norm += v * v;
        norm = Math.sqrt(norm) || 1;
        return vec.map((v) => v / norm);
      });
    },
  };
}
