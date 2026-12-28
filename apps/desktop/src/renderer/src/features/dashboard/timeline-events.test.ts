import type { DashboardEvent, Employee } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import { describeEvent } from './timeline-events.js';

const employees = [{ id: 'emp-iris', name: 'Iris' } as Employee];

function event(overrides: Record<string, unknown>): DashboardEvent {
  return {
    id: 1,
    companyId: 'co-1',
    actorId: 'orchestrator',
    actorKind: 'orchestrator',
    payload: {},
    createdAt: 1,
    ...overrides,
  } as unknown as DashboardEvent;
}

describe('describeEvent', () => {
  it('names the employee and the reason when work fails, though the orchestrator reports it', () => {
    const entry = describeEvent(
      event({
        type: 'work.failed',
        payload: { employeeId: 'emp-iris', error: 'Provider is Proprietary Cloud-tier' },
      }),
      employees,
    );
    expect(entry).toEqual({
      actor: 'Iris',
      action: 'Could not finish: Provider is Proprietary Cloud-tier',
      lamp: { label: 'Failed', tone: 'fault' },
    });
  });

  it('falls back to the app itself when the payload names nobody', () => {
    const entry = describeEvent(event({ type: 'work.failed' }), employees);
    expect(entry.actor).toBe('Team-X');
    expect(entry.action).toBe('Could not finish');
  });

  it.each([
    ['Run canceled by user', 'Stopped before it finished'],
    [
      'Run canceled by user. The command was told to end, but it may still be running.',
      'Stopped before it finished. The command was told to end, but it may still be running.',
    ],
    [
      'The app closed before this reply was finished.',
      'The app closed before this reply was finished.',
    ],
  ])('does not call stopped work a failure: %s', (error, action) => {
    const entry = describeEvent(
      event({ type: 'work.failed', payload: { employeeId: 'emp-iris', error } }),
      employees,
    );
    expect(entry).toEqual({ actor: 'Iris', action, lamp: { label: 'Stopped', tone: 'off' } });
  });

  it('calls the person using the app You, whatever their stored id is', () => {
    const entry = describeEvent(
      event({ type: 'meeting.started', actorId: 'rocky', actorKind: 'user' }),
      employees,
    );
    expect(entry).toEqual({ actor: 'You', action: 'Meeting started', lamp: null });
  });

  it('lights a tool result only when it failed', () => {
    const result = (success: boolean) =>
      describeEvent(
        event({
          type: 'tool.result',
          actorId: 'emp-iris',
          actorKind: 'employee',
          payload: { toolName: 'web_search', success },
        }),
        employees,
      );
    expect(result(true)).toEqual({ actor: 'Iris', action: 'web_search answered', lamp: null });
    expect(result(false).lamp).toEqual({ label: 'Failed', tone: 'fault' });
  });
});
