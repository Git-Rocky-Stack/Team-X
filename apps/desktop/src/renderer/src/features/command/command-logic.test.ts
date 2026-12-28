import type { IpcExecuteResult, IpcParseResult } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import {
  parsedEntities,
  parsedIntent,
  resolveView,
  slashView,
  stepHistory,
  undoableTicketId,
} from './command-logic.js';

const pending = {
  intent: 'close_ticket' as const,
  entities: { ticketId: 't-1' },
  rawText: 'close it',
  classifiedAt: '2026-01-01T00:00:00.000Z',
};

describe('parsedIntent and parsedEntities', () => {
  it('reads a ready result directly', () => {
    const result: IpcParseResult = {
      kind: 'ready',
      intent: 'hire_employee',
      entities: { roleId: 'cto' },
    };
    expect(parsedIntent(result)).toBe('hire_employee');
    expect(parsedEntities(result)).toEqual({ roleId: 'cto' });
  });

  it('reads a clarification from what is pending', () => {
    const result: IpcParseResult = {
      kind: 'needs_clarification',
      missing: 'ticketId',
      prompt: 'Which ticket?',
      pending,
    };
    expect(parsedIntent(result)).toBe('close_ticket');
    expect(parsedEntities(result)).toEqual({ ticketId: 't-1' });
  });
});

describe('resolveView', () => {
  it.each([
    ['tickets', 'tickets'],
    ['the org chart', 'org'],
    ['Meetings view', 'meetings'],
    ['user-guide', 'user-guide'],
    ['cost breakdown', 'telemetry'],
    ['dashboard', 'dashboard'],
  ])('finds the view for %s', (spoken, view) => {
    expect(resolveView(spoken)).toBe(view);
  });

  it('prefers the specific view over the dashboard', () => {
    expect(resolveView('the telemetry dashboard')).toBe('telemetry');
  });

  it('does not match a word inside another word', () => {
    expect(resolveView('organ')).toBeNull();
    expect(resolveView('')).toBeNull();
  });
});

describe('slashView', () => {
  it('reaches every view, including the hyphenated guide', () => {
    expect(slashView('/show models')).toBe('models');
    expect(slashView('/show user-guide')).toBe('user-guide');
    expect(slashView('/SHOW Autonomy')).toBe('autonomy');
  });

  it('rejects other slash commands and unknown views', () => {
    expect(slashView('/hire someone')).toBeNull();
    expect(slashView('/show')).toBeNull();
    expect(slashView('/show nonsense')).toBeNull();
  });
});

describe('undoableTicketId', () => {
  const ok = (
    result: Partial<Extract<IpcExecuteResult, { kind: 'ok' }>>,
  ): Extract<IpcExecuteResult, { kind: 'ok' }> => ({
    kind: 'ok',
    intent: 'create_ticket',
    summary: 'Done',
    ...result,
  });

  it('offers undo for a ticket that was just filed', () => {
    expect(undoableTicketId(ok({ resultId: 't-9' }))).toBe('t-9');
  });

  it('offers nothing where no undo exists', () => {
    expect(undoableTicketId(ok({}))).toBeNull();
    expect(undoableTicketId(ok({ intent: 'create_project', resultId: 'p-1' }))).toBeNull();
    expect(undoableTicketId(ok({ intent: 'assign_ticket' }))).toBeNull();
  });
});

describe('stepHistory', () => {
  it('walks back past the first entry and stops at the oldest', () => {
    expect(stepHistory(null, 'older', 3)).toBe(0);
    expect(stepHistory(0, 'older', 3)).toBe(1);
    expect(stepHistory(2, 'older', 3)).toBe(2);
  });

  it('walks forward to the empty line', () => {
    expect(stepHistory(1, 'newer', 3)).toBe(0);
    expect(stepHistory(0, 'newer', 3)).toBeNull();
    expect(stepHistory(null, 'newer', 3)).toBeNull();
  });

  it('has nowhere to go without history', () => {
    expect(stepHistory(null, 'older', 0)).toBeNull();
  });
});
