/**
 * Wires Enhanced AI to the database, retrieval and the company's model. It
 * runs after the RAG service, which it needs.
 */

import { SYSTEM_AGENT_ROLE_ID } from '@team-x/shared-types';

import type { TeamXDb } from '../db/client.js';
import {
  createEnhancedAiKnowledgeRepo,
  createEnhancedAiMemoryRepo,
} from '../db/repos/enhanced-ai-memory.js';
import type { ResolveProvider } from '../orchestrator/index.js';
import { type EnhancedAiService, createEnhancedAiService } from '../services/enhanced-ai.js';
import { runGovernedCompletion } from '../services/governed-completion.js';

import { calcCost } from './cost.js';
import type { PlatformServices } from './platform-services.js';
import type { ProviderRouting } from './provider-routing.js';
import type { RagAndContext } from './rag.js';
import type { Repositories } from './repositories.js';
import { runtime } from './runtime-state.js';

const HELPER_MODEL = 'Helper model in Settings, Providers, under Enhanced AI';

export interface EnhancedAiDeps
  extends Pick<Repositories, 'settingsRepo' | 'companiesRepo' | 'employeesRepo' | 'runsRepo'>,
    Pick<PlatformServices, 'modelCallGate'>,
    Pick<ProviderRouting, 'resolveProvider' | 'providerFactory'>,
    Pick<RagAndContext, 'ragService'> {
  db: TeamXDb;
}

/** Null while retrieval is off: Enhanced AI needs it, and nothing else. */
export function bootEnhancedAi(deps: EnhancedAiDeps): EnhancedAiService | null {
  const {
    db,
    settingsRepo,
    companiesRepo,
    employeesRepo,
    runsRepo,
    resolveProvider,
    providerFactory,
    ragService,
    modelCallGate,
  } = deps;

  if (ragService === null) {
    console.log('[enhanced-ai] off: it needs retrieval and an embedding provider');
    return null;
  }

  /**
   * One model call for a company, as its system agent: on the provider and
   * model that agent uses unless Settings, Enhanced AI names others, held to
   * the company's budget and recorded as a run, like an agent turn.
   */
  async function complete(prompt: string, { companyId }: { companyId: string }): Promise<string> {
    const company = companiesRepo.getById(companyId);
    if (!company) throw new Error(`[enhanced-ai] complete: no company "${companyId}"`);
    const systemAgentRow = employeesRepo.findSystemByRoleId(company.id, SYSTEM_AGENT_ROLE_ID);
    if (!systemAgentRow) {
      throw new Error(
        `[enhanced-ai] complete: no system agent for company "${company.id}"; start-up should have created one`,
      );
    }
    const actorRow = employeesRepo.getById(systemAgentRow.id);
    if (!actorRow) {
      throw new Error(`[enhanced-ai] complete: system agent "${systemAgentRow.id}" is gone`);
    }
    // Read per call, so a change applies at once.
    const llmProviderPref = settingsRepo.get<string>('llm_provider', 'auto');
    const llmModelPref = settingsRepo.get<string>('llm_model', 'auto');
    let resolved: Awaited<ReturnType<ResolveProvider>>;
    if (providerFactory === null || (llmProviderPref === 'auto' && llmModelPref === 'auto')) {
      resolved = await resolveProvider(actorRow);
    } else if (llmProviderPref !== 'auto') {
      resolved = await providerFactory.create({
        providerId: llmProviderPref,
        chosenAt: 'as Helper provider in Settings, Providers, under Enhanced AI',
        ...(llmModelPref !== 'auto' ? { model: llmModelPref, modelSetting: HELPER_MODEL } : {}),
      });
    } else {
      // Model chosen, provider on auto: the model runs on the provider of the system agent.
      resolved = await resolveProvider(actorRow, {
        model: llmModelPref,
        modelSetting: HELPER_MODEL,
      });
    }
    const budget = runtime.budgetGovernanceServiceInstance;
    return runGovernedCompletion(
      {
        accounting: {
          runsRepo,
          calcCost,
          ...(budget ? { recordRunSpend: (runId: string) => budget.recordRunSpend(runId) } : {}),
        },
        gate: modelCallGate,
      },
      {
        companyId: company.id,
        employeeId: actorRow.id,
        resolved,
        system: '',
        prompt,
      },
    );
  }

  const service = createEnhancedAiService({
    rag: ragService,
    memoryRepo: createEnhancedAiMemoryRepo(db),
    knowledgeRepo: createEnhancedAiKnowledgeRepo(db),
    complete,
    features: () => ({
      queryExpansionEnabled: settingsRepo.get<boolean>('query_expansion_enabled', true),
      longTermMemoryEnabled: settingsRepo.get<boolean>('long_term_memory_enabled', true),
      knowledgeGraphEnabled: settingsRepo.get<boolean>('knowledge_graph_enabled', true),
    }),
  });
  console.log('[enhanced-ai] ready');
  return service;
}
