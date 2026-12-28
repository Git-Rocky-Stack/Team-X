import type { DashboardEvent } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import { type TurnState, applyTurnEvent } from './turns.js';

const NOTHING: TurnState = { turns: {}, employeeLive: {} };

type Step = [type: string, threadId: string, payload?: object];

/** Runs events of Ada's turns, as the main process words them. */
const stateAfter = (...steps: Step[]) =>
  steps.reduce(
    (state, [type, threadId, payload]) =>
      applyTurnEvent(state, {
        type,
        actorId: 'ada',
        payload: {
          threadId,
          messageId: `msg-${threadId}`,
          employeeId: 'ada',
          offset: state.turns[threadId]?.text.length ?? 0,
          ...payload,
        },
      } as unknown as DashboardEvent),
    NOTHING,
  );

const status = (state: TurnState, employeeId = 'ada') => state.employeeLive[employeeId]?.status;

describe('applyTurnEvent', () => {
  it('ends the turn of the employee who did the work, not of whoever was there before', () => {
    const handedOver = stateAfter(
      ['work.started', 'ticket', { employeeId: 'ada' }],
      ['work.completed', 'ticket', { employeeId: 'ada' }],
      ['work.started', 'ticket', { employeeId: 'bo' }],
      ['work.completed', 'ticket', { employeeId: 'bo' }],
    );
    expect([status(handedOver, 'ada'), status(handedOver, 'bo')]).toEqual(['idle', 'idle']);
  });

  it('finds that employee by thread when an older event does not name them', () => {
    const handedOver = stateAfter(
      ['work.started', 'ticket', { employeeId: 'ada' }],
      ['work.completed', 'ticket', { employeeId: undefined }],
      ['work.started', 'ticket', { employeeId: 'bo' }],
      ['work.completed', 'ticket', { employeeId: undefined }],
    );
    expect([status(handedOver, 'ada'), status(handedOver, 'bo')]).toEqual(['idle', 'idle']);
  });

  it('keeps an employee busy until the last of their turns ends', () => {
    const two: Step[] = [
      ['work.started', 'dm'],
      ['work.started', 'ticket'],
    ];
    expect(status(stateAfter(...two, ['work.completed', 'ticket']))).toBe('thinking');
    expect(status(stateAfter(...two, ['work.completed', 'ticket'], ['work.failed', 'dm']))).toBe(
      'idle',
    );
  });

  it('writes each reply in its own thread and shows the one that started last', () => {
    const state = stateAfter(
      ['work.started', 'dm'],
      ['token.delta', 'dm', { delta: 'Nearly ' }],
      ['work.started', 'ticket'],
      ['token.delta', 'ticket', { delta: 'Patching' }],
      ['token.delta', 'dm', { delta: 'done.' }],
    );
    expect([state.turns.dm?.text, state.turns.ticket?.text]).toEqual(['Nearly done.', 'Patching']);
    expect(state.employeeLive.ada).toMatchObject({
      currentStream: 'Patching',
      lastThreadId: 'ticket',
    });
  });

  it('knows where the words begin that it has seen, also after some were missed', () => {
    const joined = stateAfter(['token.delta', 'dm', { offset: 7, delta: 'done' }]);
    expect(joined.turns.dm).toMatchObject({ from: 7, text: 'done' });
    const again = stateAfter(
      ['work.started', 'dm'],
      ['token.delta', 'dm', { offset: 0, delta: 'Nearly ' }],
      ['token.delta', 'dm', { offset: 11, delta: ' now' }],
    );
    expect(again.turns.dm).toMatchObject({ from: 11, text: ' now' });
  });

  it('keeps the reason a chat failed when other work starts', () => {
    const state = stateAfter(
      ['work.failed', 'dm', { error: 'No key.' }],
      ['work.started', 'ticket'],
    );
    expect(state.employeeLive.ada?.lastFailure).toMatchObject({ threadId: 'dm', error: 'No key.' });
  });

  it('leaves the state alone for events that are not about a turn', () => {
    expect(stateAfter(['ticket.updated', 'dm'])).toBe(NOTHING);
  });
});
