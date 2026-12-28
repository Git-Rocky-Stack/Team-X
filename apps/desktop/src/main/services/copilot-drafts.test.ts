import { DESTRUCTIVE_INTENTS } from '@team-x/intelligence';
import { describe, expect, it } from 'vitest';

import { parseDrafts, runnableAction, suggestedActionGuide } from './copilot-drafts.js';

const LINE = 'x'.repeat(200);
const act = (actionIntent: string, actionEntities?: unknown, actionSuggestion = 'Do it') =>
  runnableAction({ actionSuggestion, actionIntent, actionEntities });

describe('runnableAction', () => {
  it.each<[string, Record<string, string>]>([
    ['create_ticket', { title: 'Fix login' }],
    ['create_ticket', { title: 'Fix login', description: 'It is blank.', priority: 'high' }],
    ['create_goal', { title: 'Ship v4', description: 'By spring.' }],
    ['create_project', { name: 'Atlas', description: 'The new site.' }],
    ['call_meeting', { agenda: 'Blocked tickets' }],
    ['search_vault', { query: 'api spec' }],
    ['show_view', { view: 'telemetry' }],
    ['check_status', {}],
    ['complex_request', {}],
  ])('keeps %s with what it needs: %o', (intent, entities) => {
    expect(act(intent, entities)).toEqual({ intent, entities });
  });

  it.each([
    'create_ticket',
    'create_goal',
    'create_project',
    'call_meeting',
    'search_vault',
    'show_view',
  ])('drops %s when a text it needs is missing, blank or no text', (intent) => {
    expect(act(intent)).toBeNull();
    expect(act(intent, {})).toBeNull();
    for (const value of ['  ', 7, null, ['a']]) {
      const every = ['title', 'name', 'agenda', 'query', 'view'].map((key) => [key, value]);
      expect(act(intent, Object.fromEntries(every))).toBeNull();
    }
  });

  it.each([
    ...DESTRUCTIVE_INTENTS,
    'hire_employee',
    'assign_ticket',
    'reopen_ticket',
    'delete_everything',
    'constructor',
    '__proto__',
    '',
  ])('never offers "%s"', (intent) => {
    const ids = { employeeId: 'e-1', ticketId: 't-1', meetingId: 'm-1', roleId: 'r-1' };
    expect(act(intent, { ...ids, newLevel: 'lead', title: 'x', name: 'x' })).toBeNull();
  });

  it('fills in only texts, never an id or a date', () => {
    expect(
      act('create_ticket', { title: 'x', assigneeId: 'e-1', ticketId: 't-1', slaHours: '1' }),
    ).toEqual({ intent: 'create_ticket', entities: { title: 'x' } });
    expect(act('call_meeting', { agenda: 'x', chairId: 'e-1', attendeeIds: 'e-1,e-2' })).toEqual({
      intent: 'call_meeting',
      entities: { agenda: 'x' },
    });
    expect(act('create_goal', { title: 'x', targetDate: '1' })?.entities).toEqual({ title: 'x' });
    expect(act('complex_request', { text: 'something else' })?.entities).toEqual({});
  });

  it('puts the priority into the words a ticket knows', () => {
    expect(act('create_ticket', { title: 'x', priority: 'P0' })?.entities.priority).toBe(
      'critical',
    );
  });

  it('shows a line as it is read, and keeps the lines of a description', () => {
    expect(
      act('create_ticket', { title: ' Fix\n\n  login ', description: ' One.\nTwo. ' })?.entities,
    ).toEqual({ title: 'Fix login', description: 'One.\nTwo.' });
  });

  it('offers nothing with a text that is too long', () => {
    expect(act('create_ticket', { title: LINE })).not.toBeNull();
    expect(act('create_ticket', { title: `${LINE}x` })).toBeNull();
    expect(act('create_ticket', { title: 'x', description: 'x'.repeat(1000) })).not.toBeNull();
    expect(act('create_ticket', { title: 'x', description: 'x'.repeat(1001) })).toBeNull();
    // Here the suggestion is the task.
    expect(act('complex_request', {}, LINE)).not.toBeNull();
    expect(act('complex_request', {}, `${LINE}x`)).toBeNull();
  });

  it('needs a suggestion to put on the button', () => {
    expect(act('check_status', {}, ' ')).toBeNull();
    expect(runnableAction({ actionIntent: 'check_status' })).toBeNull();
    expect(runnableAction({ actionSuggestion: 'Look at the team' })).toBeNull();
  });
});

describe('parseDrafts', () => {
  const insight = { category: 'cost', severity: 'info', title: 'Spend is up', body: 'By 40%.' };

  it.each([
    { actionSuggestion: null, actionIntent: null, actionEntities: null },
    { actionSuggestion: 'Look', actionIntent: 7, actionEntities: 'title' },
    { actionSuggestion: ['Look'], actionIntent: 'show_view', actionEntities: ['telemetry'] },
  ])('keeps an insight whose action makes no sense: %o', (action) => {
    const drafts = parseDrafts(JSON.stringify([{ ...insight, ...action }]));
    expect(drafts?.map((draft) => draft.title)).toEqual(['Spend is up']);
    expect(drafts?.map(runnableAction)).toEqual([null]);
  });
});

it('tells the model of every action it may suggest, and of no other', () => {
  const named = [...suggestedActionGuide().matchAll(/^ *- (\w+)/gm)].map(([, intent]) => intent);
  expect(named).toEqual([
    'create_ticket',
    'create_project',
    'create_goal',
    'call_meeting',
    'search_vault',
    'show_view',
    'check_status',
    'complex_request',
  ]);
});
