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
import type { PrivacyTier, ProviderConfig, ProviderKind } from '@team-x/shared-types';

import { parseCompanySettings } from '../db/json-columns.js';
import type { EmployeeRow } from '../db/repos/employees.js';

import {
  type ModelUse,
  THEN_USE,
  THEN_USE_FOR_INDEX,
  assertTierAllows,
  exceedsPrivacyTier,
  guardedFetch,
  guardedFetchForSdk,
  toldBy,
} from './privacy-guard.js';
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

const DEFAULT_MODEL_SETTING = 'default model in Settings, Providers';

/** The adapters would take the address of OpenAI for it, and send the work and the key there. */
const hasNoServer = ({ kind, baseUrl }: ProviderConfig) =>
  kind === 'custom-openai' && !baseUrl?.trim();

const noServer = ({ name }: ProviderConfig, thenUse = THEN_USE) =>
  `${name} has no server address. Add the provider again in Settings, Providers, with its address, and with the tier Local if it is your own server.${thenUse}`;

type KeyedStreamMaker = (options: {
  apiKey: string;
  model: string;
  baseURL?: string;
  fetch?: typeof fetch;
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

/**
 * The model that a runtime profile or Enhanced AI puts in the place of the employee's own. It goes
 * to whoever resolves, because the privacy limit judges the model that will run, and no other.
 */
export interface ModelInstead {
  model: string;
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
  resolveForEmployee(employee: EmployeeRow, instead?: ModelInstead): Promise<ResolvedProvider>;
}

export function createProviderFactory(deps: ProviderFactoryDeps): ProviderFactory {
  const { providersService, secretsStore, companiesRepo, getMaxPrivacyTier } = deps;

  /**
   * The stream of `provider`, unless it or the model sits above Settings → Privacy's
   * max tier. That is checked BEFORE `buildStream`, so a refused provider
   * never has its API key read or an SDK client constructed, and again with
   * every request, because the limit and what a name stands for can change.
   */
  async function buildAllowedStream(
    provider: ProviderConfig,
    model: string,
    remedy: Pick<ModelUse, 'remedyScope' | 'modelSetting'>,
  ): Promise<ProviderStreamFn> {
    if (getMaxPrivacyTier === undefined) return buildStream(provider, model);
    const use = (): ModelUse => ({
      provider,
      model,
      maxTier: getMaxPrivacyTier(),
      ...remedy,
      purpose: 'run',
    });
    assertTierAllows(use());
    const stream = await buildStream(provider, model, use);
    return async function* (args) {
      try {
        yield* stream(args);
      } catch (err) {
        throw toldBy(err) ?? err;
      }
    };
  }

  /**
   * The bound stream of a provider. The key is read here, and nowhere earlier, so
   * it never reaches the `ResolvedProvider` that telemetry logs.
   */
  async function buildStream(
    provider: ProviderConfig,
    model: string,
    use?: () => ModelUse,
  ): Promise<ProviderStreamFn> {
    const { baseUrl: baseURL, kind } = provider;
    const optionsWith = (apiKey?: string) => ({
      model,
      ...(baseURL ? { baseURL } : {}),
      ...(use ? { fetch: guardedFetchForSdk(use, apiKey) } : {}),
    });
    if (kind === 'ollama') return makeOllamaStream(optionsWith());

    const makeStream = KEYED_STREAMS[kind];
    if (!makeStream) throw new Error(`[provider-factory] ${provider.name} is not supported.`);
    const apiKey = await secretsStore.getApiKey(provider.id);
    if (!apiKey) throw new Error(`[provider-factory] ${provider.name} has no API key.`);
    return makeStream({ apiKey, ...optionsWith(apiKey) });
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
  function modelFor(provider: ProviderConfig, override?: string | null): string {
    // First, since what v3.5.0 saved without an address has no default model either.
    if (hasNoServer(provider)) throw new Error(noServer(provider));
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
    const model = modelFor(provider, args.model);
    const stream = await buildAllowedStream(provider, model, {
      remedyScope: 'none',
      modelSetting: args.model ? 'model' : DEFAULT_MODEL_SETTING,
    });
    return { providerName: provider.id, providerKind: provider.kind, model, stream };
  }

  async function resolveForEmployee(
    employee: EmployeeRow,
    instead?: ModelInstead,
  ): Promise<ResolvedProvider> {
    const provider = await pickConfigured(employee.providerPref, employee.companyId);
    if (instead) return create({ providerId: provider.id, model: instead.model });
    const model = modelFor(provider, employee.modelPref);
    // Nobody sees or changes an employee of the app itself, such as the one behind Copilot.
    const stream = await buildAllowedStream(provider, model, {
      remedyScope: employee.isSystem ? 'none' : 'employee',
      modelSetting: employee.modelPref
        ? `model for ${employee.name} in Org, under Details`
        : DEFAULT_MODEL_SETTING,
    });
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

  const { getMaxPrivacyTier } = args;
  if (getMaxPrivacyTier === undefined) return buildRawEmbedAdapter(config, args);

  const use = (): ModelUse => ({
    provider: config,
    model: args.model,
    maxTier: getMaxPrivacyTier(),
    remedyScope: 'retrieval',
    purpose: 'embedding',
    modelSetting: 'embedding model in Settings, Providers, under Retrieval, and restart Team-X',
  });
  const adapter = await buildRawEmbedAdapter(config, args, use);
  return (
    adapter && {
      ...adapter,
      embed: async (texts) => {
        assertTierAllows(use());
        return adapter.embed(texts);
      },
    }
  );
}

/** Kind→embed-adapter dispatch for `buildEmbedAdapter` (no tier guard). */
async function buildRawEmbedAdapter(
  config: ProviderConfig,
  args: { model: string; dimension: number; secretsStore: EmbedSecretsReader },
  use?: () => ModelUse,
): Promise<EmbedAdapter | null> {
  const optionsWith = (apiKey?: string) => ({
    model: args.model,
    dimension: args.dimension,
    ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
    ...(use ? { fetchImpl: guardedFetch(use, apiKey) } : {}),
  });
  if (config.kind === 'ollama') return makeOllamaEmbedAdapter(optionsWith());

  if (config.kind === 'openai' || config.kind === 'custom-openai') {
    const apiKey = await args.secretsStore.getApiKey(config.id);
    if (apiKey === null || apiKey.length === 0) return null;
    if (hasNoServer(config)) {
      const { model, dimension } = args;
      const problem = new Error(noServer(config, THEN_USE_FOR_INDEX));
      return { model, dimension, embed: () => Promise.reject(problem) };
    }
    return makeOpenAIEmbedAdapter({ apiKey, ...optionsWith(apiKey) });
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
