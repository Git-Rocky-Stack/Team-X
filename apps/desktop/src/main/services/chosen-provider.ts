/**
 * What a person reads when the provider or the runtime that somebody chose cannot be used.
 *
 * Another one never takes its place: the work would go to a company that nobody chose for it.
 */

import { isUnreadableProviderId } from '@team-x/shared-types';

/** The choice that serves every employee without one of their own, and Copilot. */
export const AS_WORKSPACE_DEFAULT = 'as Default provider in Workspace settings';

/** Stops the work. The message is shown as it is, so it names what was chosen and the way out. */
export class ChosenProviderUnusableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChosenProviderUnusableError';
  }
}

export interface ChosenPlace {
  /** Where it was chosen. It completes "choose another provider ..." and "choose it ...". */
  chosenAt?: string;
  /** What comes of it. It completes "Ollama is switched off, so ...". */
  outcome?: string;
  /** What is left to do after the choice. */
  afterwards?: string;
}

const NOT_SENT = 'this request was not sent';

function unusable(problem: string, remedy: string, place: ChosenPlace) {
  const { outcome = NOT_SENT, afterwards } = place;
  const steps = afterwards ? `${remedy} ${afterwards}` : remedy;
  return new ChosenProviderUnusableError(`${problem}, so ${outcome}. ${steps}`);
}

const orAnother = ({ chosenAt }: ChosenPlace) =>
  chosenAt ? `, or choose another provider ${chosenAt}.` : '.';

/**
 * Nobody chose one, and neither of the two that Team-X takes by itself can be used. One of them
 * that was removed and added again has another id, so it has to be chosen like any other.
 */
export const noProviderReady = () =>
  unusable(
    'No provider is ready',
    `In Settings, Providers, switch one on, or add one and switch it on. Then choose it ${AS_WORKSPACE_DEFAULT}.`,
    {},
  );

/**
 * It may have been removed, or never have been here, and its name is not known any more.
 * Added again, a provider gets another id.
 */
export const missingProvider = (providerId: string, place: ChosenPlace) =>
  unusable(
    `${isUnreadableProviderId(providerId) ? 'The chosen provider' : `The provider "${providerId}"`} is not in Settings, Providers`,
    place.chosenAt
      ? `Choose another provider ${place.chosenAt}. If you add this one again, switch it on and choose it there too.`
      : 'Add it again there, and switch it on.',
    place,
  );

export const switchedOffProvider = (name: string, place: ChosenPlace) =>
  unusable(
    `${name} is switched off`,
    `Switch it on in Settings, Providers${orAnother(place)}`,
    place,
  );

export const providerWithoutKey = (name: string, place: ChosenPlace) =>
  unusable(
    `${name} has no API key`,
    `Enter its key in Settings, Providers${orAnother(place)}`,
    place,
  );

export const providerWithoutModel = (name: string, place: ChosenPlace) =>
  unusable(
    `${name} has no default model`,
    'Enter the default model in Settings, Providers.',
    place,
  );

/** `problem` is what this kind of provider cannot do. */
export const unfitProvider = (problem: string, place: ChosenPlace) =>
  unusable(
    problem,
    `Choose another provider ${place.chosenAt ?? 'in Settings, Providers'}.`,
    place,
  );

/**
 * What is left to do for a provider that was added again. Team-X adds each one switched off, and
 * whoever used the old one is still set to that.
 */
export const thenChoose = (chosenAt = 'where this one was chosen') =>
  `switch it on, and choose it ${chosenAt}`;

/** The search index takes its provider, address and model once, when Team-X starts (`boot/rag.ts`). */
export const THEN_CHOOSE_FOR_INDEX = 'switch it on, choose it under Retrieval, and restart Team-X';

/** The adapters would take the address of OpenAI for it, and send the work and the key there. */
export const providerWithoutAddress = (name: string, then: string) =>
  new ChosenProviderUnusableError(
    `${name} has no server address. Add the provider again in Settings, Providers, with its address, and with the tier Local if it is your own server. Then ${then}.`,
  );

/** `remedy` is what brings the runtime back, under Autonomy, Runtimes. */
export const unusableRuntime = (problem: string, remedy: string, employeeName: string) =>
  unusable(
    problem,
    `${remedy} in Autonomy, Runtimes, or choose another Runtime profile, or None, for ${employeeName} in Org, under Details.`,
    {},
  );
