import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const currentDirname = dirname(fileURLToPath(import.meta.url));
const APP_PATH = join(currentDirname, '..', '..', 'App.tsx');
const STORE_PATH = join(currentDirname, '..', '..', 'store', 'app-store.ts');
const SIDENAV_PATH = join(currentDirname, '..', '..', 'app', 'sidenav.tsx');
const HOOK_PATH = join(currentDirname, '..', '..', 'hooks', 'use-operators.ts');
const CLOUD_HOOK_PATH = join(currentDirname, '..', '..', 'hooks', 'use-cloud-link.ts');
const RUNTIME_HOOK_PATH = join(currentDirname, '..', '..', 'hooks', 'use-runtime-profiles.ts');
const RUNTIME_OPERATIONS_HOOK_PATH = join(
  currentDirname,
  '..',
  '..',
  'hooks',
  'use-runtime-operations.ts',
);
const AUTONOMY_DOCTOR_HOOK_PATH = join(
  currentDirname,
  '..',
  '..',
  'hooks',
  'use-autonomy-doctor.ts',
);
const AUTONOMY_BENCHMARK_HOOK_PATH = join(
  currentDirname,
  '..',
  '..',
  'hooks',
  'use-autonomy-benchmark.ts',
);
const AGENT_IMPROVEMENT_HOOK_PATH = join(
  currentDirname,
  '..',
  '..',
  'hooks',
  'use-agent-improvement.ts',
);
const ROUTINES_HOOK_PATH = join(currentDirname, '..', '..', 'hooks', 'use-routines.ts');
const BUDGETS_HOOK_PATH = join(currentDirname, '..', '..', 'hooks', 'use-budgets.ts');
const APPROVALS_HOOK_PATH = join(currentDirname, '..', '..', 'hooks', 'use-approvals.ts');
const ARTIFACTS_HOOK_PATH = join(currentDirname, '..', '..', 'hooks', 'use-artifacts.ts');
const MEMORY_HOOK_PATH = join(currentDirname, '..', '..', 'hooks', 'use-memory.ts');
const CLIENT_PATH = join(currentDirname, 'autonomy-client.ts');
const VIEW_PATH = join(currentDirname, 'autonomy-view.tsx');
const AUTONOMY_DOCTOR_PANEL_PATH = join(currentDirname, 'autonomy-doctor-panel.tsx');
const AUTONOMY_BENCHMARK_PANEL_PATH = join(currentDirname, 'autonomy-benchmark-panel.tsx');
const AGENT_IMPROVEMENT_PANEL_PATH = join(currentDirname, 'agent-improvement-panel.tsx');
const RUNTIME_OPERATIONS_PANEL_PATH = join(currentDirname, 'runtime-operations-panel.tsx');
const RUNTIME_PANEL_PATH = join(currentDirname, 'runtime-profiles-panel.tsx');
const ROUTINES_PANEL_PATH = join(currentDirname, 'routines-panel.tsx');
const BUDGETS_PANEL_PATH = join(currentDirname, 'budgets-panel.tsx');
const APPROVALS_PANEL_PATH = join(currentDirname, 'approvals-panel.tsx');
const ARTIFACTS_PANEL_PATH = join(currentDirname, 'artifacts-panel.tsx');
const MEMORY_PANEL_PATH = join(currentDirname, 'memory-panel.tsx');

const appSrc = readFileSync(APP_PATH, 'utf8');
const storeSrc = readFileSync(STORE_PATH, 'utf8');
const sidenavSrc = readFileSync(SIDENAV_PATH, 'utf8');
const hookSrc = readFileSync(HOOK_PATH, 'utf8');
const cloudHookSrc = readFileSync(CLOUD_HOOK_PATH, 'utf8');
const runtimeHookSrc = readFileSync(RUNTIME_HOOK_PATH, 'utf8');
const runtimeOperationsHookSrc = readFileSync(RUNTIME_OPERATIONS_HOOK_PATH, 'utf8');
const autonomyDoctorHookSrc = readFileSync(AUTONOMY_DOCTOR_HOOK_PATH, 'utf8');
const autonomyBenchmarkHookSrc = readFileSync(AUTONOMY_BENCHMARK_HOOK_PATH, 'utf8');
const agentImprovementHookSrc = readFileSync(AGENT_IMPROVEMENT_HOOK_PATH, 'utf8');
const routinesHookSrc = readFileSync(ROUTINES_HOOK_PATH, 'utf8');
const budgetsHookSrc = readFileSync(BUDGETS_HOOK_PATH, 'utf8');
const approvalsHookSrc = readFileSync(APPROVALS_HOOK_PATH, 'utf8');
const artifactsHookSrc = readFileSync(ARTIFACTS_HOOK_PATH, 'utf8');
const memoryHookSrc = readFileSync(MEMORY_HOOK_PATH, 'utf8');
const clientSrc = readFileSync(CLIENT_PATH, 'utf8');
const viewSrc = readFileSync(VIEW_PATH, 'utf8');
const autonomyDoctorPanelSrc = readFileSync(AUTONOMY_DOCTOR_PANEL_PATH, 'utf8');
const autonomyBenchmarkPanelSrc = readFileSync(AUTONOMY_BENCHMARK_PANEL_PATH, 'utf8');
const agentImprovementPanelSrc = readFileSync(AGENT_IMPROVEMENT_PANEL_PATH, 'utf8');
const runtimeOperationsPanelSrc = readFileSync(RUNTIME_OPERATIONS_PANEL_PATH, 'utf8');
const runtimePanelSrc = readFileSync(RUNTIME_PANEL_PATH, 'utf8');
const routinesPanelSrc = readFileSync(ROUTINES_PANEL_PATH, 'utf8');
const budgetsPanelSrc = readFileSync(BUDGETS_PANEL_PATH, 'utf8');
const approvalsPanelSrc = readFileSync(APPROVALS_PANEL_PATH, 'utf8');
const artifactsPanelSrc = readFileSync(ARTIFACTS_PANEL_PATH, 'utf8');
const memoryPanelSrc = readFileSync(MEMORY_PANEL_PATH, 'utf8');
const read = (file: string) => readFileSync(join(currentDirname, file), 'utf8');
const accessPanelSrc = read('access-panel.tsx');
const invitesPanelSrc = read('invites-panel.tsx');
const inviteFormSrc = read('invite-form-dialog.tsx');
const cloudLinkPanelSrc = read('cloud-link-panel.tsx');
const sharingPanelSrc = read('sharing-panel.tsx');

describe('Autonomy shell wiring', () => {
  it('adds autonomy as a top-level app destination', () => {
    expect(storeSrc).toContain("| 'autonomy'");
    expect(appSrc).toContain("import('./features/autonomy/autonomy-view.js')");
    expect(appSrc).toContain("case 'autonomy':");
    expect(appSrc).toContain('<AutonomyView company={activeCompany} companyId={companyId} />');
  });

  it('exposes the new autonomy entry in the navigation shell', () => {
    expect(sidenavSrc).toContain("{ label: 'Autonomy', view: 'autonomy' }");
  });

  it('adds a company-scoped operators hook and autonomy shell content', () => {
    expect(hookSrc).toContain("queryKey: ['operators', companyId]");
    expect(hookSrc).toContain('autonomyClient.operators.list(requireString(companyId,');
    expect(hookSrc).toContain("queryKey: ['operators', 'sharing-readiness', companyId]");
    expect(hookSrc).toContain('autonomyClient.operators.readiness(requireString(companyId,');
    expect(hookSrc).toContain("queryKey: ['operators', 'invites', companyId]");
    expect(hookSrc).toContain('autonomyClient.operators.listInvites');
    expect(hookSrc).toContain('autonomyClient.operators.createInvite');
    expect(hookSrc).toContain('autonomyClient.operators.revokeInvite');
    expect(hookSrc).toContain('autonomyClient.operators.acceptInvite');
    expect(storeSrc).toContain("autonomySubview: 'access'");
    expect(storeSrc).toContain('autonomyMemoryThreadId: string | null;');
    expect(storeSrc).toContain('setAutonomySubview: (subview: AutonomySubview) => void;');
    expect(storeSrc).toContain('setAutonomyMemoryThreadId: (threadId: string | null) => void;');
    expect(storeSrc).toContain('openAutonomyMemory: (threadId: string | null) => void;');
    expect(viewSrc).toContain('useAppStore((state) => state.autonomySubview)');
    expect(viewSrc).toContain('useAppStore((state) => state.setAutonomySubview)');
    expect(viewSrc).toContain('AUTONOMY_SUBVIEWS');
    expect(viewSrc).toContain("{ value: 'benchmarks', label: 'Bench' }");
    expect(viewSrc).toContain("{ value: 'improvement', label: 'Improve' }");
    expect(viewSrc).toContain('data-autonomy-view=""');
    expect(viewSrc).toContain('data-autonomy-subview={subview}');
    expect(viewSrc).toContain('<AccessPanel companyId={companyId} />');
    expect(accessPanelSrc).toContain('<InvitesPanel companyId={companyId} />');
    expect(accessPanelSrc).toContain('<SharingPanel companyId={companyId} />');
    expect(accessPanelSrc).toContain('<CloudLinkPanel companyId={companyId} />');
    expect(accessPanelSrc).toContain('Invite Operator');
    expect(sharingPanelSrc).toContain('useSharingReadiness(companyId)');
    expect(sharingPanelSrc).toContain("onClick={() => openSettingsSection('portability')}");
    expect(sharingPanelSrc).toContain('Open Portability');
    expect(cloudLinkPanelSrc).toContain('useCloudWorkspaceLink(companyId)');
    expect(cloudLinkPanelSrc).toContain('data-cloud-link-card=""');
    expect(cloudLinkPanelSrc).toContain('MaturityBadge feature="cloudWorkspaceLink"');
    expect(cloudLinkPanelSrc).toContain('Link Workspace');
    expect(cloudLinkPanelSrc).toContain("'Unlink'");
    expect(cloudLinkPanelSrc).toContain("'Reconnect'");
    expect(invitesPanelSrc).toContain('useOperatorInvites(companyId)');
    expect(invitesPanelSrc).toContain('data-operator-invites=""');
    expect(invitesPanelSrc).toContain('data-operator-invite={invite.id}');
    expect(invitesPanelSrc).toContain('MaturityBadge feature="operatorInvites"');
    expect(invitesPanelSrc).toContain("'Accept Here'");
    expect(invitesPanelSrc).toContain('label="Revoke"');
    expect(inviteFormSrc).toContain('useCreateOperatorInvite(companyId)');
    expect(inviteFormSrc).toContain('submitLabel="Create Invite"');
    expect(viewSrc).toContain(
      "import { RuntimeProfilesPanel } from './runtime-profiles-panel.js';",
    );
    expect(viewSrc).toContain(
      "import { RuntimeOperationsPanel } from './runtime-operations-panel.js';",
    );
    expect(viewSrc).toContain("import { AutonomyDoctorPanel } from './autonomy-doctor-panel.js';");
    expect(viewSrc).toContain(
      "import { AutonomyBenchmarkPanel } from './autonomy-benchmark-panel.js';",
    );
    expect(viewSrc).toContain(
      "import { AgentImprovementPanel } from './agent-improvement-panel.js';",
    );
    expect(viewSrc).toContain('<AutonomyDoctorPanel companyId={companyId} />');
    expect(viewSrc).toContain('<AutonomyBenchmarkPanel companyId={companyId} />');
    expect(viewSrc).toContain('<AgentImprovementPanel companyId={companyId} />');
    expect(viewSrc).toContain('<RuntimeOperationsPanel companyId={companyId} />');
    expect(viewSrc).toContain('<RuntimeProfilesPanel companyId={companyId} />');
    expect(viewSrc).toContain('<RuntimeBindingsPanel companyId={companyId} />');
    expect(viewSrc).toContain("import { RoutinesPanel } from './routines-panel.js';");
    expect(viewSrc).toContain('<RoutinesPanel companyId={companyId} />');
    expect(viewSrc).toContain("import { BudgetsPanel } from './budgets-panel.js';");
    expect(viewSrc).toContain('<BudgetsPanel companyId={companyId} company={company} />');
    expect(viewSrc).toContain("import { ApprovalsPanel } from './approvals-panel.js';");
    expect(viewSrc).toContain('<ApprovalsPanel companyId={companyId} company={company} />');
    expect(viewSrc).toContain("import { ArtifactsPanel } from './artifacts-panel.js';");
    expect(viewSrc).toContain('<ArtifactsPanel companyId={companyId} />');
    expect(viewSrc).toContain("import { MemoryPanel } from './memory-panel.js';");
    expect(viewSrc).toContain('<MemoryPanel companyId={companyId} />');
    expect(cloudHookSrc).toContain("queryKey: ['cloud-link', companyId]");
    expect(cloudHookSrc).toContain('autonomyClient.cloud.getWorkspaceLink');
    expect(cloudHookSrc).toContain('autonomyClient.cloud.linkWorkspace');
    expect(cloudHookSrc).toContain('autonomyClient.cloud.unlinkWorkspace');
    expect(cloudHookSrc).toContain('autonomyClient.cloud.reconnectWorkspace');
  });

  it('adds runtime hooks and a runtime panel with native pickers and health posture', () => {
    expect(clientSrc).toContain('export const autonomyClient = {');
    expect(clientSrc).toContain('runtimeOperations: {');
    expect(clientSrc).toContain('ipc.runtimeOperations.snapshot');
    expect(clientSrc).toContain('ipc.operators.listInvites');
    expect(clientSrc).toContain('ipc.operators.createInvite');
    expect(clientSrc).toContain('ipc.operators.revokeInvite');
    expect(clientSrc).toContain('ipc.operators.acceptInvite');
    expect(runtimeHookSrc).toContain(
      "import { autonomyClient } from '@/features/autonomy/autonomy-client.js';",
    );
    expect(runtimeHookSrc).toContain("queryKey: ['runtime-profiles', companyId]");
    expect(runtimeHookSrc).toContain(
      "autonomyClient.runtimeProfiles.list(requireString(companyId, 'companyId'))",
    );
    expect(runtimeHookSrc).toContain('autonomyClient.runtimeProfiles.create');
    expect(runtimeHookSrc).toContain('autonomyClient.runtimeProfiles.update');
    expect(runtimeHookSrc).toContain('autonomyClient.runtimeProfiles.bindEmployee');
    expect(runtimeHookSrc).toContain('autonomyClient.runtimeProfiles.validate');
    expect(runtimeOperationsHookSrc).toContain("queryKey: ['runtime-operations', companyId]");
    expect(runtimeOperationsHookSrc).toContain('autonomyClient.runtimeOperations.snapshot');
    expect(runtimeOperationsHookSrc).toContain('refetchInterval: 3000');
    expect(autonomyDoctorHookSrc).toContain("queryKey: ['autonomy-doctor', companyId]");
    expect(autonomyDoctorHookSrc).toContain('autonomyClient.autonomyDoctor.run');
    expect(clientSrc).toContain('autonomyDoctor: {');
    expect(clientSrc).toContain('ipc.autonomyDoctor.run');
    expect(clientSrc).toContain('autonomyBenchmark: {');
    expect(clientSrc).toContain('ipc.autonomyBenchmark.run');
    expect(clientSrc).toContain('agentImprovement: {');
    expect(clientSrc).toContain('ipc.agentImprovement.list');
    expect(clientSrc).toContain('ipc.agentImprovement.run');
    expect(agentImprovementHookSrc).toContain("queryKey: ['agent-improvement', companyId]");
    expect(agentImprovementHookSrc).toContain('autonomyClient.agentImprovement.list');
    expect(agentImprovementHookSrc).toContain('autonomyClient.agentImprovement.run');
    expect(agentImprovementPanelSrc).toContain('data-agent-improvement-panel=""');
    expect(agentImprovementPanelSrc).toContain('scan.mutate()');
    expect(agentImprovementPanelSrc).toContain('Scan Now');
    expect(agentImprovementPanelSrc).toContain('error={scan.error}');
    expect(autonomyDoctorPanelSrc).toContain('data-autonomy-doctor-panel=""');
    expect(autonomyDoctorPanelSrc).toContain('data-autonomy-doctor-check={check.id}');
    expect(autonomyDoctorPanelSrc).toContain('data-autonomy-doctor-finding={finding.id}');
    expect(autonomyDoctorPanelSrc).toContain('doctor.refetch()');
    expect(runtimeOperationsPanelSrc).toContain('data-runtime-operations-panel=""');
    expect(runtimeOperationsPanelSrc).toContain('data-runtime-session={session.id}');
    expect(runtimeOperationsPanelSrc).toContain('data-runtime-checkout={checkout.id}');
    expect(runtimeOperationsPanelSrc).toContain('session.lastHeartbeatAt');
    expect(runtimePanelSrc).toContain('Create Runtime');
    expect(runtimePanelSrc).toContain('data-runtime-profiles-panel=""');
    expect(runtimePanelSrc).toContain('data-runtime-profile-card={profile.id}');
    const bindingsSrc = read('runtime-bindings-panel.tsx');
    expect(bindingsSrc).toContain('useBindEmployeeRuntimeProfile(');
    expect(bindingsSrc).toContain('data-runtime-employee-binding={employee.id}');
    expect(bindingsSrc).toContain('Workspace default');
    const runtimeDetailSrc = read('runtime-profile-detail.tsx');
    expect(runtimeDetailSrc).toContain('data-runtime-adapter-diagnostics={profile.id}');
    expect(runtimeDetailSrc).toContain('data-runtime-validation-result={profile.id}');
    expect(runtimeDetailSrc).toContain('lastHealthMessage');
    expect(read('runtime-profile-facts.ts')).toContain('lastHealthStatus');
  });

  it('adds an autonomy benchmark hook and operator-facing benchmark panel', () => {
    expect(storeSrc).toContain("| 'benchmarks'");
    expect(autonomyBenchmarkHookSrc).toContain("mutationKey: ['autonomy-benchmark', companyId]");
    expect(autonomyBenchmarkHookSrc).toContain('autonomyClient.autonomyBenchmark.run');
    expect(autonomyBenchmarkHookSrc).toContain('runtimeKinds: input.runtimeKinds');
    expect(autonomyBenchmarkHookSrc).toContain('scenarioIds: input.scenarioIds');
    expect(autonomyBenchmarkPanelSrc).toContain('data-autonomy-benchmark-panel=""');
    expect(autonomyBenchmarkPanelSrc).toContain('Run Benchmark');
    expect(autonomyBenchmarkPanelSrc).toContain('data-autonomy-benchmark-runtime={kind}');
    expect(autonomyBenchmarkPanelSrc).toContain('data-autonomy-benchmark-scenario={scenarioId}');
    const resultsSrc = read('benchmark-results.tsx');
    expect(resultsSrc).toContain('data-autonomy-benchmark-summary=""');
    expect(resultsSrc).toContain('data-autonomy-benchmark-results=""');
    expect(resultsSrc).toContain('data-autonomy-benchmark-result={result.scenarioId}');
    // Nothing real runs, and the panel has to say so next to the button.
    expect(autonomyBenchmarkPanelSrc).toContain('Simulated, so nothing is charged');
  });

  it('adds routine hooks and a routine panel with cadence and run history', () => {
    expect(routinesHookSrc).toContain(
      "import { autonomyClient } from '@/features/autonomy/autonomy-client.js';",
    );
    expect(routinesHookSrc).toContain("queryKey: ['routines', companyId]");
    expect(routinesHookSrc).toContain(
      "queryKey: ['routine-runs', companyId, routineId ?? null, limit]",
    );
    expect(routinesHookSrc).toContain(
      "autonomyClient.routines.list(requireString(companyId, 'companyId'))",
    );
    expect(routinesHookSrc).toContain('autonomyClient.routines.create');
    expect(routinesHookSrc).toContain('autonomyClient.routines.update');
    expect(routinesHookSrc).toContain('autonomyClient.routines.runNow');
    expect(routinesPanelSrc).toContain('Create Routine');
    expect(routinesPanelSrc).toContain('Recent runs');
    expect(routinesPanelSrc).toContain('data-routines-panel=""');
    expect(routinesPanelSrc).toContain('data-routine-card={routine.id}');
    expect(read('routine-runs.tsx')).toContain('data-routine-run={run.id}');
    expect(read('routine-detail.tsx')).toContain('Run Now');
  });

  it('adds budget hooks and a budget panel with policy, ledger, and approval surfaces', () => {
    expect(budgetsHookSrc).toContain(
      "import { autonomyClient } from '@/features/autonomy/autonomy-client.js';",
    );
    expect(budgetsHookSrc).toContain("queryKey: ['budgets', 'overview', companyId]");
    expect(budgetsHookSrc).toContain("queryKey: ['budgets', 'policies', companyId]");
    expect(budgetsHookSrc).toContain(
      "queryKey: ['budgets', 'ledger', companyId, scopeKind ?? null, scopeRefId ?? null, limit]",
    );
    expect(budgetsHookSrc).toContain(
      "autonomyClient.budgets.getOverview(requireString(companyId, 'companyId'))",
    );
    expect(budgetsHookSrc).toContain(
      "autonomyClient.budgets.listPolicies(requireString(companyId, 'companyId'))",
    );
    expect(budgetsHookSrc).toContain('autonomyClient.budgets.createPolicy');
    expect(budgetsHookSrc).toContain('autonomyClient.budgets.updatePolicy');
    expect(budgetsHookSrc).toContain('autonomyClient.budgets.deletePolicy');
    expect(budgetsPanelSrc).toContain('Create Budget');
    expect(budgetsPanelSrc).toContain('Charges');
    expect(budgetsPanelSrc).toContain('Waiting for approval');
    expect(budgetsPanelSrc).toContain('providerMix.map(');
    expect(budgetsPanelSrc).toContain('data-budgets-panel=""');
    expect(budgetsPanelSrc).toContain('data-budget-policy={policy.id}');
    expect(budgetsPanelSrc).toContain('data-budget-ledger={entry.id}');
    expect(budgetsPanelSrc).toContain('data-budget-approval={item.id}');
  });

  it('adds approval hooks and a unified approvals panel with decision controls', () => {
    expect(approvalsHookSrc).toContain(
      "import { autonomyClient } from '@/features/autonomy/autonomy-client.js';",
    );
    expect(approvalsHookSrc).toContain(
      "queryKey: ['approvals', companyId, kind ?? null, status ?? null]",
    );
    expect(approvalsHookSrc).toContain('autonomyClient.approvals.list');
    expect(approvalsHookSrc).toContain('autonomyClient.approvals.review');
    expect(approvalsPanelSrc).toContain('data-approvals-panel=""');
    expect(approvalsPanelSrc).toContain('data-approval-card={item.id}');
    const approvalDetailSrc = read('approval-detail.tsx');
    expect(approvalDetailSrc).toContain('Approve');
    expect(approvalDetailSrc).toContain('Deny');
    expect(approvalDetailSrc).toContain('latestDecision');
  });

  it('adds artifact hooks and a real artifacts panel with preview and jump actions', () => {
    expect(artifactsHookSrc).toContain(
      "import { autonomyClient } from '@/features/autonomy/autonomy-client.js';",
    );
    expect(artifactsHookSrc).toContain("queryKey: ['artifacts', companyId, limit]");
    expect(artifactsHookSrc).toContain('autonomyClient.artifacts.list');
    expect(artifactsHookSrc).toContain("event.type !== 'routine.runCompleted'");
    expect(artifactsHookSrc).toContain("event.type !== 'approval.reviewed'");
    expect(artifactsHookSrc).toContain("event.type !== 'vault.file_created'");
    expect(artifactsPanelSrc).toContain('data-artifacts-panel=""');
    expect(artifactsPanelSrc).toContain('data-artifact-card={artifact.id}');
    const artifactDetailSrc = read('artifact-detail.tsx');
    expect(artifactDetailSrc).toContain('previewFacts(artifact.preview)');
    expect(artifactDetailSrc).toContain('Open Ticket');
    expect(artifactDetailSrc).toContain('Open Files');
  });

  it('adds memory hooks and a thread-focused memory panel', () => {
    expect(clientSrc).toContain('memory: {');
    expect(clientSrc).toContain('ipc.memory.getThreadDigest');
    expect(clientSrc).toContain('ipc.memory.listRunCheckpoints');
    expect(clientSrc).toContain('ipc.memory.packThreadContext');
    expect(memoryHookSrc).toContain("queryKey: ['memory', 'digest', companyId, threadId]");
    expect(memoryHookSrc).toContain(
      "queryKey: ['memory', 'checkpoints', companyId, threadId, limit]",
    );
    expect(memoryHookSrc).toContain('queryKey: [');
    expect(memoryHookSrc).toContain("'memory',");
    expect(memoryHookSrc).toContain("'packed-context',");
    expect(memoryHookSrc).toContain('targetTokenBudget ?? null,');
    expect(memoryHookSrc).toContain('recentTurnLimit ?? null,');
    expect(memoryHookSrc).toContain('autonomyClient.memory.getThreadDigest');
    expect(memoryHookSrc).toContain('autonomyClient.memory.listRunCheckpoints');
    expect(memoryHookSrc).toContain('autonomyClient.memory.packThreadContext');
    expect(memoryPanelSrc).toContain('data-memory-panel=""');
    expect(memoryPanelSrc).toContain('state.autonomyMemoryThreadId');
    expect(memoryPanelSrc).toContain('state.setAutonomyMemoryThreadId');
    expect(memoryPanelSrc).toContain('data-memory-thread-select=""');
    expect(memoryPanelSrc).toContain("invalidateQueries({ queryKey: ['memory'] })");
    expect(memoryPanelSrc).toContain('Open Chat');
    expect(memoryPanelSrc).toContain('<MemoryDigest ');
    const checkpointsSrc = read('memory-checkpoints.tsx');
    expect(checkpointsSrc).toContain('data-memory-checkpoint={checkpoint.id}');
    expect(checkpointsSrc).toContain('resumeOrigin.checkpointKind');
    expect(checkpointsSrc).toContain('Picked up after');
    expect(read('memory-context.tsx')).toContain('data-memory-dropped-block={drop.blockId}');
  });
});
