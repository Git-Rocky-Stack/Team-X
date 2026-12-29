/**
 * Turns a provider and a model, or a whole employee, into a stream the
 * orchestrator can run. This is the only file in the main process that builds
 * adapters from the provider router, so the enabled switch, the stored key and
 * the privacy tier are checked in one place.
 *
 * An employee gets the provider that was chosen for them, else the workspace's
 * default. One of these that cannot be used stops the work (`chosen-provider.ts`).
 * Only where nobody chose, Anthropic serves, then the local Ollama: a fresh
 * install without a key runs locally. The model is the employee's, else the
 * provider's, else the one in `DEFAULT_MODEL_BY_KIND`. What a role file prefers
 * is not read here; the system prompt is built where role files are parsed.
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
  AS_WORKSPACE_DEFAULT,
  type ChosenPlace,
  THEN_CHOOSE_FOR_INDEX,
  missingProvider,
  noProviderReady,
  providerWithoutAddress,
  providerWithoutKey,
  providerWithoutModel,
  switchedOffProvider,
  thenChoose,
  unfitProvider,
} from './chosen-provider.js';
import {
  type ModelUse,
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

const hasNoServer = ({ kind, baseUrl }: ProviderConfig) =>
  kind === 'custom-openai' && !baseUrl?.trim();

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
  /** Where it was chosen: it completes "choose another ...". */
  modelSetting: string;
}

export interface ProviderFactory {
  /**
   * The provider that the caller names: "Test connection" in the settings,
   * Enhanced AI, and a runtime profile. Rejects as `resolveForEmployee` does.
   */
  create(args: {
    providerId: string;
    model?: string;
    /** Where the provider was chosen: it completes "choose another provider ...". */
    chosenAt?: string;
    /** Where `model` was chosen: it completes "choose another ...". */
    modelSetting?: string;
  }): Promise<ResolvedProvider>;

  /**
   * The provider and model for an employee. The one that was chosen for them, or
   * else for the workspace, is used or the work stops: with a
   * `PrivacyTierViolationError` above the limit, and with a
   * `ChosenProviderUnusableError` when it is gone, off, or not set up. Without a
   * choice, the first built-in one that is ready and allowed serves. Fits
   * `ResolveProvider` of `orchestrator/index.ts`.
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
    remedy: Pick<ModelUse, 'remedyScope' | 'modelSetting' | 'chosenAt'>,
  ): Promise<ProviderStreamFn> {
    if (getMaxPrivacyTier === undefined) return buildStream(provider, model, remedy);
    const use = (): ModelUse => ({
      provider,
      model,
      maxTier: getMaxPrivacyTier(),
      ...remedy,
      purpose: 'run',
    });
    // The limit comes first: nobody should switch on a provider that it forbids.
    assertTierAllows(use());
    const stream = await buildStream(provider, model, remedy, use);
    return async function* (args) {
      try {
        yield* stream(args);
      } catch (err) {
        throw toldBy(err) ?? err;
      }
    };
  }

  /**
   * The bound stream of a provider that is switched on and set up. The key is read
   * here, and nowhere earlier, so it never reaches the `ResolvedProvider` that
   * telemetry logs.
   */
  async function buildStream(
    provider: ProviderConfig,
    model: string,
    place: ChosenPlace,
    use?: () => ModelUse,
  ): Promise<ProviderStreamFn> {
    const { baseUrl: baseURL, kind, name } = provider;
    if (!provider.enabled) throw switchedOffProvider(name, place);
    const optionsWith = (apiKey?: string) => ({
      model,
      ...(baseURL ? { baseURL } : {}),
      ...(use ? { fetch: guardedFetchForSdk(use, apiKey) } : {}),
    });
    if (kind === 'ollama') return makeOllamaStream(optionsWith());

    const makeStream = KEYED_STREAMS[kind];
    if (!makeStream) {
      throw unfitProvider(`Team-X does not know this kind of provider: ${name}`, place);
    }
    const apiKey = await secretsStore.getApiKey(provider.id);
    if (!apiKey) throw providerWithoutKey(name, place);
    return makeStream({ apiKey, ...optionsWith(apiKey) });
  }

  /** The provider that was chosen for an employee, or for their workspace, and where. */
  function choiceFor(employee: EmployeeRow): { providerId: string; chosenAt: string } | null {
    if (employee.providerPref) {
      return {
        providerId: employee.providerPref,
        chosenAt: `for ${employee.name} in Org, under Details`,
      };
    }
    const company = companiesRepo.getById(employee.companyId);
    const { defaultProviderId } = parseCompanySettings(company?.settingsJson);
    return defaultProviderId
      ? { providerId: defaultProviderId, chosenAt: AS_WORKSPACE_DEFAULT }
      : null;
  }

  function findChosen(providerId: string, place: ChosenPlace): ProviderConfig {
    const provider = providersService.get(providerId);
    if (!provider) throw missingProvider(providerId, place);
    return provider;
  }

  /**
   * The first built-in provider that is ready, for whom nobody chose one. One above
   * the limit is skipped, so that an allowed one can serve.
   */
  async function pickBuiltIn(): Promise<ProviderConfig> {
    const builtIn = [DEFAULT_ANTHROPIC_ID, DEFAULT_OLLAMA_LOCAL_ID];
    const maxTier = getMaxPrivacyTier?.();
    let skippedForTier: ProviderConfig | null = null;
    for (const id of builtIn) {
      const candidate = providersService.get(id);
      if (!candidate?.enabled || !(await providersService.isConfigured(id))) continue;
      if (maxTier === undefined || !exceedsPrivacyTier(candidate, maxTier)) return candidate;
      skippedForTier ??= candidate;
    }
    // Nothing allowed is configured: name the default the tier refused,
    // which says more than that none is ready.
    if (skippedForTier) return skippedForTier;

    throw noProviderReady();
  }

  /**
   * The model to run: the one asked for, else the provider's own default, else
   * the default of its kind. A custom server has no default of its kind.
   */
  function modelFor(
    provider: ProviderConfig,
    override: string | null | undefined,
    place: ChosenPlace,
  ): string {
    // First, since what v3.5.0 saved without an address has no default model either.
    if (hasNoServer(provider)) {
      throw providerWithoutAddress(provider.name, thenChoose(place.chosenAt));
    }
    const model = override || provider.defaultModel || DEFAULT_MODEL_BY_KIND[provider.kind];
    if (!model) throw providerWithoutModel(provider.name, place);
    return model;
  }

  const create: ProviderFactory['create'] = async (args) => {
    const { providerId, chosenAt } = args;
    const provider = findChosen(providerId, { chosenAt });
    const model = modelFor(provider, args.model, { chosenAt });
    const stream = await buildAllowedStream(provider, model, {
      remedyScope: 'none',
      modelSetting: args.model ? (args.modelSetting ?? 'model') : DEFAULT_MODEL_SETTING,
      chosenAt,
    });
    return { providerName: provider.id, providerKind: provider.kind, model, stream };
  };

  async function resolveForEmployee(
    employee: EmployeeRow,
    instead?: ModelInstead,
  ): Promise<ResolvedProvider> {
    const choice = choiceFor(employee);
    // A built-in provider that is added again gets another id, so somebody has to choose it.
    const chosenAt = choice?.chosenAt ?? AS_WORKSPACE_DEFAULT;
    const provider = choice ? findChosen(choice.providerId, choice) : await pickBuiltIn();
    if (instead) return create({ providerId: provider.id, chosenAt, ...instead });
    const model = modelFor(provider, employee.modelPref, { chosenAt });
    // Nobody sees or changes an employee of the app itself, such as the one behind Copilot.
    const stream = await buildAllowedStream(provider, model, {
      remedyScope: employee.isSystem ? 'none' : 'employee',
      modelSetting: employee.modelPref
        ? `model for ${employee.name} in Org, under Details`
        : DEFAULT_MODEL_SETTING,
      chosenAt,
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

/** The adapter is built once, when Team-X starts. */
const FOR_RETRIEVAL: ChosenPlace = {
  chosenAt: 'as Embedding provider in Settings, Providers, under Retrieval',
  outcome: 'nothing is looked up',
  afterwards: 'Then restart Team-X, and press Rebuild to add what is missing.',
};

/** Once Team-X runs, tickets, goals, projects and file names are still matched by their words. */
const GONE_SINCE: ChosenPlace = { ...FOR_RETRIEVAL, outcome: 'nothing is looked up by meaning' };

/**
 * What was on at the start needs no restart when it is switched on again. What was written
 * meanwhile went to nobody, and only Rebuild reads it.
 */
const OFF_SINCE: ChosenPlace = {
  ...GONE_SINCE,
  afterwards:
    'After you choose another one, restart Team-X. Either way, then press Rebuild to add what was written in between.',
};

/** An adapter that knows its provider and the privacy limit as they are now. */
export interface LimitedEmbedAdapter extends EmbedAdapter {
  /** Why it may not be used right now, or null. It asks no server. */
  refusal(): string | null;
}

/**
 * Resolve a provider registry name (e.g. `"ollama-local"`,
 * `"openai"`) to a bound `EmbedAdapter` that the RAG service can drive.
 *
 * Rejects with a `ChosenProviderUnusableError` when the named provider is
 * missing, disabled, of a kind without embeddings, or without its address or API key.
 * All of these mean that nothing can be looked up: the caller leaves Retrieval off,
 * and shows the message where the search index is.
 *
 * Only `ollama`, `openai`, and `custom-openai` kinds support embeddings
 * via the Phase 5 adapter surface. Cloud providers require a key; local
 * Ollama does not.
 *
 * The RAG composition root builds the adapter once at boot and keeps it, so
 * what can change meanwhile is read on EVERY `embed()` call, before any text
 * leaves: whether the provider is still there and switched on, and, when
 * `getMaxPrivacyTier` is passed, the privacy limit, because embedding sends the
 * indexed / queried text to the provider. `refusal()` says what the next call
 * would be told. The address, the key, the model and the choice of another
 * provider are those of the start.
 */
export async function buildEmbedAdapter(args: {
  provider: string;
  model: string;
  dimension: number;
  providersService: EmbedProvidersReader;
  secretsStore: EmbedSecretsReader;
  getMaxPrivacyTier?: () => PrivacyTier;
}): Promise<LimitedEmbedAdapter> {
  const config = args.providersService.get(args.provider);
  if (!config) throw missingProvider(args.provider, FOR_RETRIEVAL);
  if (!config.enabled) throw switchedOffProvider(config.name, FOR_RETRIEVAL);

  const assertStillThere = (): void => {
    const now = args.providersService.get(args.provider);
    if (!now) throw missingProvider(args.provider, GONE_SINCE);
    if (!now.enabled) throw switchedOffProvider(now.name, OFF_SINCE);
  };

  const { getMaxPrivacyTier } = args;
  const use =
    getMaxPrivacyTier &&
    ((): ModelUse => {
      assertStillThere();
      return {
        provider: config,
        model: args.model,
        maxTier: getMaxPrivacyTier(),
        remedyScope: 'retrieval',
        purpose: 'embedding',
        modelSetting: 'embedding model in Settings, Providers, under Retrieval, and restart Team-X',
      };
    });
  const assertUsable = use ? () => assertTierAllows(use()) : assertStillThere;

  const adapter = await buildRawEmbedAdapter(config, args, use);
  return {
    ...adapter,
    embed: async (texts) => {
      assertUsable();
      return adapter.embed(texts);
    },
    refusal: () => {
      try {
        assertUsable();
        return null;
      } catch (err) {
        return (err as Error).message;
      }
    },
  };
}

/** Kind→embed-adapter dispatch for `buildEmbedAdapter` (no tier guard). */
async function buildRawEmbedAdapter(
  config: ProviderConfig,
  args: { model: string; dimension: number; secretsStore: EmbedSecretsReader },
  use?: () => ModelUse,
): Promise<EmbedAdapter> {
  const optionsWith = (apiKey?: string) => ({
    model: args.model,
    dimension: args.dimension,
    ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
    ...(use ? { fetchImpl: guardedFetch(use, apiKey) } : {}),
  });
  if (config.kind === 'ollama') return makeOllamaEmbedAdapter(optionsWith());

  if (config.kind === 'openai' || config.kind === 'custom-openai') {
    // First: it has to be added again, so its key would be entered in vain.
    if (hasNoServer(config)) throw providerWithoutAddress(config.name, THEN_CHOOSE_FOR_INDEX);
    const apiKey = await args.secretsStore.getApiKey(config.id);
    if (!apiKey) throw providerWithoutKey(config.name, FOR_RETRIEVAL);
    return makeOpenAIEmbedAdapter({ apiKey, ...optionsWith(apiKey) });
  }

  throw unfitProvider(`${config.name} makes no embeddings`, FOR_RETRIEVAL);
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
