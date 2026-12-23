/** What the Electron side of the IPC layer adds: which handler answers a channel, and who hears events. */

import type { DashboardEvent } from '@team-x/shared-types';
import { BrowserWindow, ipcMain } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EventBus, EventListener } from '../orchestrator/event-bus.js';

import type { IpcHandlers } from './handlers.js';
import { HANDLER_CHANNELS, registerIpcHandlers } from './register.js';

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
}));

type Listener = (event: unknown, request?: unknown) => Promise<unknown>;

const mounted = new Map<string, Listener>();

beforeEach(() => {
  mounted.clear();
  vi.mocked(ipcMain.handle).mockImplementation((channel, listener) => {
    mounted.set(channel, listener as Listener);
  });
});

/** A bus with one job: hand an event to whoever subscribed. */
function fakeBus() {
  const listeners = new Set<EventListener>();
  return {
    subscribe(listener: EventListener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit: (event: DashboardEvent) => {
      for (const listener of listeners) listener(event);
    },
  } as unknown as EventBus & { emit(event: DashboardEvent): void };
}

/** Handlers that answer with their own name and the request they got. */
function echoHandlers(): IpcHandlers {
  return new Proxy(
    {},
    { get: (_target, name) => async (request: unknown) => ({ name, request }) },
  ) as IpcHandlers;
}

describe('registerIpcHandlers', () => {
  it('sends every channel, with its request, to the handler of the same name', async () => {
    registerIpcHandlers(echoHandlers(), fakeBus());

    expect([...mounted.keys()].sort()).toEqual([...HANDLER_CHANNELS].sort());
    for (const [channel, listener] of mounted) {
      const request = { channel };
      const [area = '', action = ''] = channel.split('.');
      expect(await listener({}, request)).toEqual({
        name: `${area}${action.charAt(0).toUpperCase()}${action.slice(1)}`,
        request,
      });
    }
  });

  it('answers a call without a request', async () => {
    registerIpcHandlers(echoHandlers(), fakeBus());

    expect(await mounted.get('companies.list')?.({})).toEqual({
      name: 'companiesList',
      request: undefined,
    });
  });

  it('passes a handler failure on to the caller', async () => {
    const handlers = {
      ...echoHandlers(),
      companiesList: () => {
        throw new Error('database is closed');
      },
    } as unknown as IpcHandlers;
    registerIpcHandlers(handlers, fakeBus());

    await expect(mounted.get('companies.list')?.({})).rejects.toThrow('database is closed');
  });

  it('forwards bus events to live windows only, and one failing window stops nobody', () => {
    const failing = window(() => {
      throw new Error('render frame was disposed');
    });
    const closed = window();
    closed.isDestroyed.mockReturnValue(true);
    const live = window();
    vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([
      failing,
      closed,
      live,
    ] as unknown as BrowserWindow[]);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const event = { id: 'e1', type: 'company.updated' } as DashboardEvent;
    const bus = fakeBus();
    const stop = registerIpcHandlers(echoHandlers(), bus);

    bus.emit(event);
    stop();
    bus.emit(event);

    expect(closed.webContents.send).not.toHaveBeenCalled();
    expect(live.webContents.send).toHaveBeenCalledOnce();
    expect(live.webContents.send).toHaveBeenCalledWith('events.dashboard', event);
    expect(errors).toHaveBeenCalledOnce();
    errors.mockRestore();
  });
});

function window(send: () => void = () => undefined) {
  return { id: 1, isDestroyed: vi.fn(() => false), webContents: { send: vi.fn(send) } };
}
