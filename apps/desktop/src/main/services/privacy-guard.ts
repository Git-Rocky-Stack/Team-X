/**
 * Settings → Privacy at the place where work leaves the app.
 *
 * `guardedFetch` sends every request of a provider, so each one is held against the limit of that
 * moment, not only the first of a turn.
 */

import {
  PRIVACY_TIER_PROVIDER_LABEL,
  PRIVACY_TIER_RANK,
  type PrivacyTier,
  type ProviderConfig,
  addressPlace,
  canBeLocal,
  exceedsPrivacyTier as exceedsTier,
  isOllamaCloudModel,
  modelPrivacyTier,
} from '@team-x/shared-types';

import {
  ChosenProviderUnusableError,
  THEN_CHOOSE_FOR_INDEX,
  thenChoose,
} from './chosen-provider.js';
import {
  type ModelLocation,
  NoAnswerError,
  NotNowError,
  RedirectedError,
  fetchWithoutRedirects,
  locateModel,
} from './model-location.js';

/** Max-tier names. They mirror the Settings → Privacy option labels verbatim. */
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
  retrieval:
    'In Settings, Providers, under Retrieval, choose an embedding model that runs on your own server and restart Team-X',
};

/** The one type that "Add provider" asks for an address. An Ollama answers it at /v1. */
const AS_OWN_SERVER = 'in Settings, Providers as OpenAI-compatible, with the tier Local';

/** Without a key Team-X takes no provider of that type, and nobody has one for an Ollama. */
const keyNote = ({ kind }: ProviderConfig) =>
  kind === 'ollama' ? ' For Ollama, any text will do as the API key.' : '';

function isPrivacyTier(value: string): value is PrivacyTier {
  return Object.hasOwn(PRIVACY_TIER_RANK, value);
}

const limitLabel = (maxTier: string) => MAX_TIER_LABEL[isPrivacyTier(maxTier) ? maxTier : 'local'];

/**
 * Thrown when Settings → Privacy's max tier forbids the provider a run (or an
 * embedding call) resolved to. The message is user-facing: it reaches the
 * dashboard verbatim through the orchestrator's `work.failed` path. So it
 * names the provider, both tiers, and the two ways out. The structured fields
 * let callers branch without parsing the message.
 */
export class PrivacyTierViolationError extends Error {
  readonly providerId: string;
  readonly providerName: string;
  readonly providerTier: string;
  readonly maxTier: string;

  constructor(args: {
    /** The refused provider, or its stand-in for an external runtime profile. */
    provider: Pick<ProviderConfig, 'id' | 'name' | 'privacyTier'>;
    model: string;
    maxTier: string;
    /** Where the user fixes it: the employee, or Retrieval in Settings, Providers (embeddings). */
    remedyScope: 'none' | 'employee' | 'retrieval';
    /** Where the provider was chosen, for who is no employee that a person can change. */
    chosenAt?: string;
    purpose: 'run' | 'embedding' | 'runtime';
    /** Why the provider ranks where it does, when that is not self-evident. */
    reason?: string;
    /** The whole message, when it is not the tier of the provider that forbids the request. */
    message?: string;
  }) {
    const { provider, model, maxTier } = args;
    const providerTierName = isPrivacyTier(provider.privacyTier)
      ? PRIVACY_TIER_PROVIDER_LABEL[provider.privacyTier]
      : 'Unclassified';
    const alternative = isPrivacyTier(maxTier)
      ? ALLOWED_ALTERNATIVE[maxTier]
      : ALLOWED_ALTERNATIVE.local;
    const place =
      args.remedyScope === 'retrieval'
        ? 'in Settings, Providers, under Retrieval, and restart Team-X'
        : args.remedyScope === 'none' && args.chosenAt;
    const scope = args.remedyScope === 'employee' ? ' for this employee' : place ? ` ${place}` : '';
    // While a runtime is chosen for somebody, their provider is not asked.
    const choose =
      args.purpose === 'runtime'
        ? `In Org, under Details, choose None as Runtime profile and ${alternative}${scope},`
        : `Choose ${alternative}${scope}${place ? ',' : ''}`;
    // Every limit refuses a tier that nobody knows.
    const remedy = isPrivacyTier(provider.privacyTier)
      ? `${choose} or raise the privacy tier`
      : choose.replace(/,$/, '');
    const subject =
      args.purpose === 'embedding'
        ? 'Embedding provider'
        : args.purpose === 'runtime'
          ? 'Runtime profile'
          : 'Provider';
    const reason = args.reason ? ` ${args.reason}` : '';
    super(
      args.message ??
        `${subject} "${provider.name} (${model})" is ${providerTierName}-tier, but Settings, Privacy allows ${limitLabel(maxTier)}.${reason} ${remedy}.`,
    );
    this.name = 'PrivacyTierViolationError';
    this.providerId = provider.id;
    this.providerName = provider.name;
    this.providerTier = provider.privacyTier;
    this.maxTier = maxTier;
  }
}

/** Whether Team-X itself refused to send the work, with a message that is written for a person. */
export const isRefusal = (err: unknown): err is Error =>
  err instanceof PrivacyTierViolationError || err instanceof ChosenProviderUnusableError;

/** `true` when `provider` sits above `maxTier`, by the shared, fail-closed rule. */
export function exceedsPrivacyTier(
  provider: Pick<ProviderConfig, 'privacyTier'>,
  maxTier: string,
): boolean {
  return exceedsTier(provider.privacyTier, maxTier);
}

/** A model that is about to get work, and what to say when it may not. */
export interface ModelUse {
  provider: ProviderConfig;
  model: string;
  maxTier: string;
  remedyScope: 'none' | 'employee' | 'retrieval';
  /** Where the provider was chosen: it completes "choose it ...". */
  chosenAt?: string;
  purpose: 'run' | 'embedding';
  /** What names the model, and where: it completes "choose another ...". */
  modelSetting: string;
}

/** What is left to do for a provider that was added again. */
const thenUse = ({ remedyScope, chosenAt }: ModelUse) =>
  remedyScope === 'retrieval' ? THEN_CHOOSE_FOR_INDEX : thenChoose(chosenAt);

/** Refuses a provider above the limit, and a model that its name or address puts above it. */
export function assertTierAllows(use: ModelUse): void {
  const { provider, model, maxTier } = use;
  if (exceedsPrivacyTier(provider, maxTier)) throw new PrivacyTierViolationError(use);
  if (!exceedsTier(modelPrivacyTier(provider, model), maxTier)) return;
  if (addressPlace(provider.baseUrl) === 'unreadable') {
    throw brokenRefusal(
      use,
      `Team-X cannot read the address of ${provider.name}`,
      `Add the provider again ${AS_OWN_SERVER} and an address that starts with http:// or https://. Then ${thenUse(use)}.${keyNote(provider)}`,
    );
  }
  if (!model.trim()) {
    throw brokenRefusal(
      use,
      `The model name for ${provider.name} is blank`,
      `Enter the ${use.modelSetting}.`,
    );
  }
  throw modelRefusal(
    use,
    isOllamaCloudModel(model)
      ? `"${model}" of ${provider.name} counts as a cloud model, because its name says "cloud".`
      : `${provider.name} has the address of Ollama's cloud, so "${model}" does not run on your own server.`,
  );
}

/**
 * For what fails under every limit. It says nothing of the limit: whoever raised it would open
 * Team-X to the cloud for everybody, and still get no answer.
 */
const brokenRefusal = (use: ModelUse, problem: string, remedy: string) =>
  new PrivacyTierViolationError({
    ...use,
    message: `${problem}, so this request was not sent. ${remedy}`,
  });

const modelRefusal = (use: ModelUse, reason: string) =>
  new PrivacyTierViolationError({
    ...use,
    message: `${reason} Settings, Privacy allows ${limitLabel(use.maxTier)}, so this request was not sent. ${OTHER_MODEL[use.remedyScope]}, or raise the privacy tier.`,
  });

/** Not that nothing was sent: the server got the request, and Team-X did not repeat it elsewhere. */
const redirectRefusal = (use: ModelUse, { target }: RedirectedError) =>
  new PrivacyTierViolationError({
    ...use,
    message: `${use.provider.name} redirects to ${target ?? 'another address'}. Settings, Privacy allows ${limitLabel(use.maxTier)}, so Team-X did not follow. If that is your own server too, add it ${AS_OWN_SERVER}, ${thenUse(use)}, or raise the privacy tier.${keyNote(use.provider)}`,
  });

function notHere(use: ModelUse, location: Exclude<ModelLocation, { at: 'server' }>) {
  const { provider } = use;
  if (location.at === 'missing') {
    return brokenRefusal(
      use,
      `${provider.name} has no model named "${use.model}"`,
      `Install it in Ollama, or choose another ${use.modelSetting}.`,
    );
  }
  const model = `"${use.model}" of ${provider.name}`;
  if (location.at === 'unknown') {
    return modelRefusal(use, `Team-X cannot tell where ${model} runs. ${location.why}`);
  }
  const behind = [location.model, location.host && `at ${location.host}`].filter(Boolean).join(' ');
  return modelRefusal(use, `${model} is a cloud model under another name: ${behind}.`);
}

/**
 * `fetch` for the work of one model. Each request is checked when it goes: every step of a turn
 * with tools, and every time the AI SDK repeats one.
 *
 * Under Local Only it also asks the server where the model runs, because a cloud model can have
 * any name, and it follows no redirect. Without a clear answer nothing goes out. When the server
 * says that it cannot answer now, that is the answer to the request, so whoever sent it reads the
 * error of the server, and may try again.
 */
export function guardedFetch(readUse: () => ModelUse, apiKey?: string): typeof fetch {
  return async (input, init) => {
    const use = readUse();
    assertTierAllows(use);
    if (!exceedsTier('open-source-cloud', use.maxTier)) return fetch(input, init);

    const { provider, model } = use;
    try {
      if (canBeLocal(provider.kind)) {
        const signal = init?.signal ?? undefined;
        const location = await locateModel({ provider, model, apiKey, signal });
        if (location.at !== 'server') throw notHere(use, location);
        // That answer can take a while, and Settings may have changed since. Nothing may wait
        // between this check and the request.
        assertTierAllows(readUse());
      }
      return await fetchWithoutRedirects(input, init);
    } catch (err) {
      if (err instanceof NotNowError) return err.answer;
      throw err instanceof RedirectedError ? redirectRefusal(use, err) : err;
    }
  };
}

/**
 * `guardedFetch` for the AI SDK, which sends a request again only after an error that looks like
 * the one of `fetch` itself. So an unanswered question about the model ends as the failed `fetch`
 * that it was, with what to tell the person as the cause, where `toldBy` finds it.
 */
export function guardedFetchForSdk(readUse: () => ModelUse, apiKey?: string): typeof fetch {
  const send = guardedFetch(readUse, apiKey);
  return async (input, init) => {
    try {
      return await send(input, init);
    } catch (err) {
      const failed = err instanceof NoAnswerError ? err.cause : null;
      throw failed instanceof TypeError ? new TypeError(failed.message, { cause: err }) : err;
    }
  };
}

/**
 * What this file has to say to the person, out of an error of the AI SDK, which wraps an error that
 * ends a repeated request. The SDK has done the repeating, so it is not left to a caller to see a
 * lost connection in it and begin again.
 */
export function toldBy(err: unknown): Error | null {
  const last = (err as { lastError?: unknown } | null | undefined)?.lastError ?? err;
  if (last instanceof PrivacyTierViolationError) return last;
  let { cause } = (last ?? {}) as { cause?: unknown };
  // The SDK puts one more error around a connection that broke in the middle of an answer.
  for (let depth = 0; depth < 5 && cause instanceof Error; depth++) {
    if (cause instanceof NoAnswerError) return new Error(cause.message, { cause: err });
    cause = cause.cause;
  }
  return null;
}
