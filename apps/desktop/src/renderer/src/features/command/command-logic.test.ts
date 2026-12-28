import type { IpcExecuteResult, IpcParseResult } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import {
  parsedEntities,
  parsedIntent,
  resolveView,
  slashView,
  stepHistory,
  undoableTicketId,
  withChoice,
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

describe('withChoice', () => {
  const choose = (
    rawText: string,
    entities: Record<string, string>,
    ambiguousWords: string | undefined,
    options: string[],
    option: string,
  ) =>
    withChoice(
      {
        kind: 'needs_clarification',
        missing: 'assigneeId',
        prompt: 'Which one?',
        options,
        ambiguousWords,
        pending: { intent: 'create_ticket', entities, rawText, classifiedAt: '' },
      },
      option,
    );
  const mikes = ['Mike Ross', 'Mike Chen'];

  it.each([
    [
      'File a ticket for the login crash and assign it to Mike',
      { title: 'login crash', assigneeQuery: 'Mike' },
      'File a ticket for the login crash and assign it to Mike Ross',
    ],
    [
      'Hire a designer reporting to Mike',
      { roleQuery: 'designer', managerQuery: 'Mike' },
      'Hire a designer reporting to Mike Ross',
    ],
    [
      'Assign the login bug to Mike',
      { ticketQuery: 'login bug', employeeQuery: 'Mike' },
      'Assign the login bug to Mike Ross',
    ],
    ['Let Mike go', { employeeQuery: 'Mike' }, 'Let Mike Ross go'],
  ])('replaces only the ambiguous words: %s', (command, entities, expected) => {
    expect(choose(command, entities, 'Mike', mikes, 'Mike Ross')).toBe(expected);
  });

  it('finds the words in upper or lower case, and with other spacing', () => {
    expect(choose('ASSIGN IT TO MIKE NOW', {}, 'Mike', mikes, 'Mike Ross')).toBe(
      'ASSIGN IT TO Mike Ross NOW',
    );
    expect(
      choose(
        'Close the login   bug today',
        {},
        'login bug',
        ['Login bug on iOS'],
        'Login bug on iOS',
      ),
    ).toBe('Close the Login bug on iOS today');
  });

  it('takes special characters in names literally', () => {
    const options = ['C++ (Senior) $& Dev', 'C++ Lead'];
    expect(choose('Hire a C++ dev?', {}, 'C++', options, 'C++ (Senior) $& Dev')).toBe(
      'Hire a C++ (Senior) $& Dev dev?',
    );
    const irish = ["Sean O'Brien [Ops]", "Ann O'Brien"];
    expect(choose("Fire O'Brien.", {}, "O'Brien", irish, "Sean O'Brien [Ops]")).toBe(
      "Fire Sean O'Brien [Ops].",
    );
    expect(choose('Promote José to lead', {}, 'José', ['José Díaz'], 'José Díaz')).toBe(
      'Promote José Díaz to lead',
    );
  });

  it('never cuts into a longer word', () => {
    expect(choose('Tell Mikey that Mike-Ann left', {}, 'Mike', mikes, 'Mike Ross')).toBe(
      'Tell Mikey that Mike-Ann left',
    );
    expect(choose('File mike@acme.com bounces for Mike', {}, 'Mike', mikes, 'Mike Ross')).toBe(
      'File mike@acme.com bounces for Mike Ross',
    );
  });

  it.each([
    'mike.ross@acme.com',
    'j.mike@acme.com',
    'ops+mike@acme.com',
    'sam@mike.com',
    'a@b.mike',
  ])('never cuts into the address %s', (address) => {
    const command = `File a ticket for ${address} about the login`;
    expect(choose(command, {}, 'mike', mikes, 'Mike Ross')).toBe(command);
    expect(choose(`${command}, for Mike`, {}, 'mike', mikes, 'Mike Ross')).toBe(
      `${command}, for Mike Ross`,
    );
  });

  it('replaces an address that is itself the unclear part', () => {
    expect(choose('Assign it to mike@acme.com.', {}, 'mike@acme.com', mikes, 'Mike Ross')).toBe(
      'Assign it to Mike Ross.',
    );
  });

  it('never doubles a name that is already written out', () => {
    const names = ['Mike', 'Mike Ross'];
    expect(choose('Assign the bug to Mike Ross', {}, 'Mike', names, 'Mike Ross')).toBe(
      'Assign the bug to Mike Ross',
    );
    expect(choose('Assign the bug to mike', {}, 'Mike', names, 'Mike')).toBe(
      'Assign the bug to Mike',
    );
    expect(choose('Tell Mike Ross that Mike left', {}, 'Mike', names, 'Mike Ross')).toBe(
      'Tell Mike Ross that Mike Ross left',
    );
  });

  it('leaves a name that is part of the title', () => {
    const command = "File a ticket for Mike's laptop and assign it to Mike";
    const entities = { title: "Mike's laptop", assigneeQuery: 'Mike' };
    expect(choose(command, entities, 'Mike', mikes, 'Mike Chen')).toBe(
      "File a ticket for Mike's laptop and assign it to Mike Chen",
    );
  });

  it('keeps the command as typed when it is not clear which words are meant', () => {
    const twice = 'Tell Mike that Mike is late';
    expect(choose(twice, {}, 'Mike', mikes, 'Mike Ross')).toBe(twice);
    const absent = 'File a crash ticket for our new hire';
    expect(choose(absent, {}, 'Mike', mikes, 'Mike Ross')).toBe(absent);
    expect(choose(absent, {}, undefined, mikes, 'Mike Ross')).toBe(absent);
    expect(choose(absent, {}, ' ', mikes, 'Mike Ross')).toBe(absent);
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
