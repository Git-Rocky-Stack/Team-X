/**
 * Unit tests for the proactive.* IPC handlers.
 *
 * Exercises the IpcHandlers surface directly through createIpcHandlers()
 * with a stub deps surface. Tests cover:
 * - proactive.setEnabled
 * - proactive.decomposeGoal
 * - proactive.scanForWork
 * - proactive.getState
 *
 * Phase 6 — Proactive Execution System — Slice 3
 */

import { describe, expect, it, vi } from 'vitest';

import { makeHandlerDeps } from '../test-utils/handler-deps.js';

import {
  type IpcHandlerDeps,
  type IpcProactiveTriggerService,
  createIpcHandlers,
} from './handlers.js';

function makeDeps() {
  const proactiveTriggerService = {
    isEnabled: vi.fn((_companyId: string) => true),
    setEnabled: vi.fn(),
    decomposeGoal: vi.fn(async () => undefined),
    scanForWork: vi.fn(async () => ({ queuedCount: 0 })),
    getState: vi.fn<IpcProactiveTriggerService['getState']>(() => ({
      activeWork: 0,
      queuedWork: 0,
      lastScanAt: null,
    })),
  } satisfies IpcProactiveTriggerService;
  const settingsRepo = {
    getProactive: vi.fn(() => ({ enabled: true, autonomyMode: 'balanced' })),
    setProactive: vi.fn(),
  };
  return {
    ...makeHandlerDeps({
      settingsRepo: settingsRepo as unknown as IpcHandlerDeps['settingsRepo'],
      bus: { emit: vi.fn() },
    }),
    proactiveTriggerService,
  };
}

describe('proactive IPC handlers', () => {
  describe('proactive.setEnabled', () => {
    it('toggles proactive mode via service', async () => {
      const deps = makeDeps();
      const handlers = createIpcHandlers(deps);

      await handlers.proactiveSetEnabled({
        companyId: 'company-123',
        enabled: true,
      });

      expect(deps.proactiveTriggerService.setEnabled).toHaveBeenCalledWith({
        companyId: 'company-123',
        enabled: true,
      });
    });

    it('never writes the workspace-wide master flag from a per-company switch', async () => {
      // Regression: this handler used to call settingsRepo.setProactive({ enabled })
      // so flipping company A's switch silently enabled/disabled proactive
      // work for EVERY company. The per-company choice is persisted by the
      // trigger service in that company's settings; the global master flag
      // is only written through settings.setProactive.
      const deps = makeDeps();
      const handlers = createIpcHandlers(deps);

      await handlers.proactiveSetEnabled({ companyId: 'company-a', enabled: false });
      await handlers.proactiveSetEnabled({ companyId: 'company-a', enabled: true });

      expect(deps.settingsRepo.setProactive).not.toHaveBeenCalled();
      expect(deps.proactiveTriggerService.setEnabled).toHaveBeenNthCalledWith(1, {
        companyId: 'company-a',
        enabled: false,
      });
      expect(deps.proactiveTriggerService.setEnabled).toHaveBeenNthCalledWith(2, {
        companyId: 'company-a',
        enabled: true,
      });
    });

    it('rejects a non-boolean enabled flag', async () => {
      const deps = makeDeps();
      const handlers = createIpcHandlers(deps);

      await expect(
        handlers.proactiveSetEnabled({
          companyId: 'company-a',
          enabled: 'yes' as unknown as boolean,
        }),
      ).rejects.toThrow(/enabled must be a boolean/);
      expect(deps.proactiveTriggerService.setEnabled).not.toHaveBeenCalled();
    });

    it('validates companyId is a non-empty string', async () => {
      const deps = makeDeps();
      const handlers = createIpcHandlers(deps);

      await expect(
        handlers.proactiveSetEnabled({
          companyId: '',
          enabled: true,
        }),
      ).rejects.toThrow(/companyId is required/);
    });
  });

  describe('proactive.decomposeGoal', () => {
    it('calls proactiveTriggerService.decomposeGoal with correct args', async () => {
      const deps = makeDeps();
      const handlers = createIpcHandlers(deps);

      const result = await handlers.proactiveDecomposeGoal({
        companyId: 'company-123',
        goalId: 'goal-456',
      });

      expect(deps.proactiveTriggerService.decomposeGoal).toHaveBeenCalledWith({
        companyId: 'company-123',
        goalId: 'goal-456',
      });
      expect(result).toEqual({
        success: true,
      });
    });

    it('validates companyId is a non-empty string', async () => {
      const deps = makeDeps();
      const handlers = createIpcHandlers(deps);

      await expect(
        handlers.proactiveDecomposeGoal({
          companyId: '',
          goalId: 'goal-456',
        }),
      ).rejects.toThrow(/companyId is required/);
    });

    it('validates goalId is a non-empty string', async () => {
      const deps = makeDeps();
      const handlers = createIpcHandlers(deps);

      await expect(
        handlers.proactiveDecomposeGoal({
          companyId: 'company-123',
          goalId: '',
        }),
      ).rejects.toThrow(/goalId is required/);
    });
  });

  describe('proactive.scanForWork', () => {
    it('calls proactiveTriggerService.scanForWork and returns count', async () => {
      const deps = makeDeps();
      deps.proactiveTriggerService.scanForWork.mockResolvedValue({ queuedCount: 3 });
      const handlers = createIpcHandlers(deps);

      const result = await handlers.proactiveScanForWork({
        companyId: 'company-123',
      });

      expect(deps.proactiveTriggerService.scanForWork).toHaveBeenCalledWith({
        companyId: 'company-123',
      });
      expect(result).toEqual({
        queuedCount: 3,
      });
    });

    it('validates companyId is a non-empty string', async () => {
      const deps = makeDeps();
      const handlers = createIpcHandlers(deps);

      await expect(
        handlers.proactiveScanForWork({
          companyId: '',
        }),
      ).rejects.toThrow(/companyId is required/);
    });
  });

  describe('proactive.getState', () => {
    // Audit F2 — this handler used to return `activeWork: 0, queuedWork: 0,
    // lastScanAt: null` as literals, so the "Active Work" / "Queued Work" /
    // "Last Scan" tiles in ProactiveControls and Settings → Extensions were
    // permanently zero no matter what the orchestrator was doing. The
    // counters must come from the service.
    it('reports the runtime counters the service observed', async () => {
      const deps = makeDeps();
      deps.proactiveTriggerService.isEnabled.mockReturnValue(true);
      deps.proactiveTriggerService.getState.mockReturnValue({
        activeWork: 2,
        queuedWork: 5,
        lastScanAt: 1_700_000_000_000,
      });
      const handlers = createIpcHandlers(deps);

      const result = await handlers.proactiveGetState({
        companyId: 'company-123',
      });

      expect(deps.proactiveTriggerService.isEnabled).toHaveBeenCalledWith('company-123');
      expect(deps.proactiveTriggerService.getState).toHaveBeenCalledWith('company-123');
      expect(result).toEqual({
        enabled: true,
        activeWork: 2,
        queuedWork: 5,
        lastScanAt: 1_700_000_000_000,
      });
    });

    it('reports an idle company as zeroed with no scan timestamp', async () => {
      const deps = makeDeps();
      deps.proactiveTriggerService.isEnabled.mockReturnValue(true);
      deps.proactiveTriggerService.getState.mockReturnValue({
        activeWork: 0,
        queuedWork: 0,
        lastScanAt: null,
      });
      const handlers = createIpcHandlers(deps);

      const result = await handlers.proactiveGetState({ companyId: 'company-123' });

      expect(result).toEqual({
        enabled: true,
        activeWork: 0,
        queuedWork: 0,
        lastScanAt: null,
      });
    });

    it('validates companyId is a non-empty string', async () => {
      const deps = makeDeps();
      const handlers = createIpcHandlers(deps);

      await expect(
        handlers.proactiveGetState({
          companyId: '',
        }),
      ).rejects.toThrow(/companyId is required/);
    });
  });
});
