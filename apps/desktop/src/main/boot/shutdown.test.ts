import { beforeEach, describe, expect, it, vi } from 'vitest';

import { runtime } from './runtime-state.js';
import { claimSingleInstance, registerGracefulShutdown } from './shutdown.js';

const { app, closeDb, handlers } = vi.hoisted(() => {
  const listeners = new Map<string, (event: { preventDefault(): void }) => void>();
  return {
    handlers: listeners,
    closeDb: vi.fn(),
    app: {
      on: vi.fn((name: string, handler: (event: { preventDefault(): void }) => void) =>
        listeners.set(name, handler),
      ),
      exit: vi.fn(),
      relaunch: vi.fn(),
      requestSingleInstanceLock: vi.fn(() => true),
    },
  };
});
vi.mock('electron', () => ({ app }));
vi.mock('../db/client.js', () => ({ closeDb }));

const event = { preventDefault: vi.fn() };

describe('one app per profile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('ends a second start before it does anything', () => {
    app.requestSingleInstanceLock.mockReturnValueOnce(false);
    claimSingleInstance(vi.fn());
    expect(app.exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('shows the window of the running app for a second start', () => {
    const showWindow = vi.fn();
    claimSingleInstance(showWindow);
    expect(app.exit).not.toHaveBeenCalled();
    handlers.get('second-instance')?.(event);
    expect(showWindow).toHaveBeenCalledTimes(1);
  });
});

describe('a quit', () => {
  it('ends the work before what it runs on, then closes the database, even if a step fails', async () => {
    const reportError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const order: string[] = [];
    const service = (name: string, method: string) =>
      ({
        [method]: async () => {
          order.push(name);
          if (name === 'agentic runs') throw new Error('stuck');
        },
      }) as never;
    runtime.mcpHostInstance = service('MCP servers', 'shutdown');
    runtime.poolServiceInstance = service('local models', 'shutdownAll');
    runtime.orchestrator = service('orchestrator', 'shutdown');
    runtime.agenticLoopServiceInstance = service('agentic runs', 'stopAll');
    runtime.heartbeatServiceInstance = service('heartbeat', 'stop');
    closeDb.mockImplementation(() => order.push('database'));
    const showWindow = vi.fn();
    claimSingleInstance(showWindow);
    registerGracefulShutdown();
    app.exit.mockClear();

    handlers.get('will-quit')?.(event);
    handlers.get('will-quit')?.(event);
    handlers.get('second-instance')?.(event);
    await vi.waitFor(() => expect(app.exit).toHaveBeenCalledExactlyOnceWith(0));

    expect(order).toEqual([
      'heartbeat',
      'agentic runs',
      'orchestrator',
      'local models',
      'MCP servers',
      'database',
    ]);
    expect(reportError).toHaveBeenCalledTimes(1);
    // Started again while closing: it opens once this process has ended.
    expect(app.relaunch).toHaveBeenCalledTimes(1);
    expect(showWindow).not.toHaveBeenCalled();
  });
});
