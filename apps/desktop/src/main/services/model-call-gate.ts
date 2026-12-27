/**
 * What may still keep a model from being called outside an agent turn: by the command
 * palette, the Copilot, meeting minutes, the planner and Enhanced AI. Finding the
 * provider takes a while and a pause takes longer, so each of them looks here right
 * before the call. Agent turns have their own look in the orchestrator, which can put
 * a turn back in its queue.
 */

import { AppClosingError } from '../orchestrator/turn-abort.js';

import type { BudgetPayer } from './budget-admission.js';
import { unlessAborted } from './unless-aborted.js';
import { waitUntilUnpaused } from './wait-until-unpaused.js';

export type ModelCallPayer = Pick<BudgetPayer, 'companyId' | 'employeeId' | 'runtimeProfileId'>;

export interface ModelCallGateDeps {
  companiesRepo: { getById(id: string): { status: string } | null };
  isCapReached(payer: ModelCallPayer): boolean;
}

export interface ModelCallGate {
  isArchived(companyId: string): boolean;
  /** Throws why no model may be called now. Wait for nothing between this and the call. */
  assertOpen(payer: ModelCallPayer): void;
  /** The app closes: from now on no model is called. */
  close(): void;
}

/** Why a model was not called, in words for the person. */
export class ModelCallRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelCallRefusedError';
  }
}

export function createModelCallGate({
  companiesRepo,
  isCapReached,
}: ModelCallGateDeps): ModelCallGate {
  let isClosing = false;
  const isArchived = (companyId: string) => companiesRepo.getById(companyId)?.status === 'archived';

  return {
    isArchived,
    assertOpen(payer) {
      if (isClosing) throw new AppClosingError();
      if (isArchived(payer.companyId)) {
        throw new ModelCallRefusedError('This workspace is archived.');
      }
      if (isCapReached(payer)) {
        throw new ModelCallRefusedError(
          'Budget cap reached, so the model was not called. Raise it in Autonomy, Budgets to let work go on.',
        );
      }
    },
    close() {
      isClosing = true;
    },
  };
}

export interface ModelCallChecks<TKind extends string> {
  gate: Pick<ModelCallGate, 'isArchived' | 'assertOpen'>;
  orchestrator: { isCompanyPaused(companyId: string): boolean };
  budgetGovernance?: {
    assertExecutionAllowed(
      input: ModelCallPayer & { executionKind: TKind },
    ): Promise<{ allowed: boolean; reason: string | null }>;
  };
  pauseGatePollMs?: number;
}

/** Asks the budgets, which may ask the person for approval. Throws when they say no. */
export async function askBudgets<TKind extends string>(
  { budgetGovernance }: Pick<ModelCallChecks<TKind>, 'budgetGovernance'>,
  payer: ModelCallPayer & { executionKind: TKind },
): Promise<void> {
  const admission = await budgetGovernance?.assertExecutionAllowed(payer);
  if (admission && !admission.allowed) {
    throw new ModelCallRefusedError(admission.reason ?? 'A budget does not allow this model call.');
  }
}

/**
 * Waits while the workspace is paused and asks the budgets, then takes the last look.
 * They are asked before every call: what an earlier one cost, in this run or another, may
 * have reached the line where a person has to approve more. An archived workspace is not
 * waited for: nothing resumes it.
 */
export async function waitForModelCall<TKind extends string>(
  checks: ModelCallChecks<TKind>,
  payer: ModelCallPayer & { executionKind: TKind },
  signal: AbortSignal,
): Promise<void> {
  const { gate, orchestrator, pauseGatePollMs } = checks;
  const { companyId } = payer;
  const isHeld = () => orchestrator.isCompanyPaused(companyId) && !gate.isArchived(companyId);
  do {
    await waitUntilUnpaused(isHeld, signal, pauseGatePollMs);
    if (!gate.isArchived(companyId)) await unlessAborted(askBudgets(checks, payer), signal);
  } while (isHeld());
  gate.assertOpen(payer);
}
