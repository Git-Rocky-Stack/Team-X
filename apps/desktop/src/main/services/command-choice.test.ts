/**
 * What happens after a person picks one of several matches: the command is read
 * again with the id of the choice. The real resolver and slot filler run here;
 * only the model that classifies the text is a stand-in. Each command below is
 * written as what a model would read in it, so the second reading is made from
 * the second text and not from the first.
 */

import {
  type IntentClassifier,
  type IntentName,
  createEntityResolver,
  createSlotFiller,
} from '@team-x/intelligence';
import type { Employee, Meeting, RoleSpec, Ticket } from '@team-x/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { createCommandService } from './command-service.js';
import type { CommandServiceDeps, ParseResult } from './command-types.js';

const DEC_3 = new Date(2026, 11, 3, 9, 30).getTime();
const DEC_4 = new Date(2026, 11, 4, 9, 30).getTime();

const named = (id: string, name: string, title = '', createdAt = DEC_3) =>
  ({ id, name, title, createdAt }) as Employee;
const titled = (id: string, title: string, more: Partial<Ticket> = {}) =>
  ({
    id,
    title,
    description: '',
    status: 'open',
    priority: 'medium',
    createdAt: DEC_3,
    ...more,
  }) as Ticket;
const about = (id: string, agenda: string, status: Meeting['status'] = 'active') =>
  ({ id, agenda, status, startedAt: DEC_3 }) as Meeting;
const role = (id: string, name: string, level: string) =>
  ({ frontmatter: { id, name, level } }) as RoleSpec;

const EMPLOYEES = [
  named('e-mike', 'Mike'),
  named('e-ross', 'Mike Ross'),
  named('e-sarah-1', 'Sarah Chen', 'Designer'),
  named('e-sarah-2', 'Sarah Chen', 'Engineer'),
];
const TICKETS = [titled('t-login', 'Login bug'), titled('t-ios', 'Login bug on iOS')];
const MEETINGS = [
  about('m-1', 'Launch plan A'),
  about('m-2', 'Launch plan B'),
  about('m-0', 'Launch plan', 'ended'),
];
const ROLES = [
  role('ux-designer', 'UX Designer', 'senior'),
  role('ui-designer', 'UI Designer', 'senior'),
  role('eng-lead', 'Engineering Lead', 'lead'),
  role('qa-lead', 'QA Lead', 'lead'),
];

type Entities = Record<string, string>;

function paletteFor(intent: IntentName, { employees = EMPLOYEES, tickets = TICKETS } = {}) {
  const classify = vi.fn<IntentClassifier['classify']>(async (rawText) => ({
    intent,
    entities: JSON.parse(rawText) as Entities,
    confidence: 0.9,
    missingSlots: [],
    rawText,
  }));
  const service = createCommandService({
    classifier: { classify },
    resolver: createEntityResolver({
      listEmployees: async () => employees,
      getTicketById: async () => null,
      searchTickets: async (query) =>
        tickets.filter(({ title, description }) =>
          `${title} ${description}`.toLowerCase().includes(query.toLowerCase()),
        ),
      searchVault: async () => [],
      listRoles: async () => ROLES,
      listMeetings: async () => MEETINGS,
      getActiveMeeting: async () => null,
    }),
    slotFiller: createSlotFiller(),
    // Reading a command calls no handler and writes nothing.
    handlers: {} as CommandServiceDeps['handlers'],
    historyRepo: {} as CommandServiceDeps['historyRepo'],
    bus: {} as CommandServiceDeps['bus'],
  });
  const read = (entities: Entities, chosenIds?: string[]) =>
    service.parse(JSON.stringify(entities), { companyId: 'co-1', chosenIds });
  return { read, classify };
}

function question(result: ParseResult) {
  if (result.kind !== 'needs_clarification') throw new Error(`asked nothing: ${result.kind}`);
  return result;
}

function answer(result: ParseResult) {
  if (result.kind === 'needs_clarification') throw new Error(`asked again: ${result.prompt}`);
  return result;
}

describe('a choice between several matches', () => {
  it.each<{
    intent: IntentName;
    entities: Entities;
    words: string;
    options: [id: string, label: string][];
    slot: string;
  }>([
    {
      intent: 'create_ticket',
      entities: { title: 'login crash', assigneeQuery: 'Mike' },
      words: 'Mike',
      options: [
        ['e-mike', 'Mike'],
        ['e-ross', 'Mike Ross'],
      ],
      slot: 'assigneeId',
    },
    {
      intent: 'hire_employee',
      entities: { roleQuery: 'UX Designer', managerQuery: 'mike' },
      words: 'mike',
      options: [
        ['e-mike', 'Mike'],
        ['e-ross', 'Mike Ross'],
      ],
      slot: 'managerId',
    },
    {
      intent: 'hire_employee',
      entities: { roleQuery: 'designer' },
      words: 'designer',
      options: [
        ['ux-designer', 'UX Designer'],
        ['ui-designer', 'UI Designer'],
      ],
      slot: 'roleId',
    },
    {
      intent: 'assign_ticket',
      entities: { ticketQuery: 'login bug', employeeQuery: 'Mike Ross' },
      words: 'login bug',
      options: [
        ['t-login', 'Login bug'],
        ['t-ios', 'Login bug on iOS'],
      ],
      slot: 'ticketId',
    },
    {
      intent: 'assign_ticket',
      entities: { ticketQuery: 'on iOS', assigneeQuery: 'Sarah' },
      words: 'Sarah',
      options: [
        ['e-sarah-1', 'Sarah Chen'],
        ['e-sarah-2', 'Sarah Chen'],
      ],
      slot: 'employeeId',
    },
    {
      intent: 'reopen_ticket',
      entities: { ticketQuery: 'login bug' },
      words: 'login bug',
      options: [
        ['t-login', 'Login bug'],
        ['t-ios', 'Login bug on iOS'],
      ],
      slot: 'ticketId',
    },
    {
      intent: 'close_ticket',
      entities: { ticketQuery: 'login bug' },
      words: 'login bug',
      options: [
        ['t-login', 'Login bug'],
        ['t-ios', 'Login bug on iOS'],
      ],
      slot: 'ticketId',
    },
    {
      intent: 'fire_employee',
      entities: { employeeQuery: 'Mike' },
      words: 'Mike',
      options: [
        ['e-mike', 'Mike'],
        ['e-ross', 'Mike Ross'],
      ],
      slot: 'employeeId',
    },
    {
      intent: 'promote_employee',
      entities: { employeeQuery: 'Mike Ross', newRoleQuery: 'lead' },
      words: 'lead',
      options: [
        ['eng-lead', 'Engineering Lead'],
        ['qa-lead', 'QA Lead'],
      ],
      slot: 'newLevel',
    },
    {
      intent: 'end_meeting',
      entities: { meetingQuery: 'launch plan' },
      words: 'launch plan',
      options: [
        ['m-1', 'Launch plan A'],
        ['m-2', 'Launch plan B'],
      ],
      slot: 'meetingId',
    },
  ])('settles $slot of $intent, whichever is picked', async ({ intent, entities, ...asked }) => {
    const { read } = paletteFor(intent);
    const { options, optionIds, ambiguousWords, missing } = question(await read(entities));
    expect(missing).toBe(asked.slot);
    expect(ambiguousWords).toBe(asked.words);
    expect(optionIds?.map((id, index) => [id, options?.[index]])).toEqual(asked.options);

    for (const [id, label] of asked.options) {
      // The palette puts the name in place of the unclear words, or leaves the text as it was.
      const withName = Object.fromEntries(
        Object.entries(entities).map(([key, said]) => [key, said === asked.words ? label : said]),
      );
      expect(answer(await read(withName, [id])).entities[asked.slot]).toBe(id);
      expect(answer(await read(entities, [id])).entities[asked.slot]).toBe(id);
    }
  });

  it('still asks for a confirmation, and names the choice in it', async () => {
    expect(
      await paletteFor('fire_employee').read({ employeeQuery: 'Mike Ross' }, ['e-ross']),
    ).toEqual(
      expect.objectContaining({
        kind: 'needs_confirmation',
        summary: expect.stringContaining('Mike Ross'),
      }),
    );
    expect(await paletteFor('end_meeting').read({ meetingQuery: 'launch' }, ['m-2'])).toEqual(
      expect.objectContaining({
        kind: 'needs_confirmation',
        summary: expect.stringContaining('Launch plan B'),
      }),
    );
  });

  it('says who a new ticket goes to', async () => {
    const { read } = paletteFor('create_ticket');
    const command = { title: 'login crash', assigneeQuery: 'Mike Ross' };
    expect(answer(await read(command, ['e-ross'])).summary).toBe(
      'File ticket: login crash, assigned to Mike Ross',
    );
  });

  it('keeps one choice while asking for the next', async () => {
    const { read } = paletteFor('assign_ticket');
    const typed = { ticketQuery: 'login', employeeQuery: 'Mike' };
    expect(question(await read(typed)).missing).toBe('ticketId');
    const named = { ...typed, ticketQuery: 'Login bug on iOS' };
    expect(question(await read(named, ['t-ios'])).missing).toBe('employeeId');
    expect(answer(await read(named, ['t-ios', 'e-mike'])).entities).toEqual({
      ticketId: 't-ios',
      employeeId: 'e-mike',
    });
  });

  it('ignores a choice the words do not match', async () => {
    const { read } = paletteFor('fire_employee');
    const { optionIds } = question(await read({ employeeQuery: 'Mike' }, ['e-sarah-1', 'unknown']));
    expect(optionIds).toEqual(['e-mike', 'e-ross']);
  });

  it('is not shown to the model', async () => {
    const { read, classify } = paletteFor('fire_employee');
    await read({ employeeQuery: 'Mike' }, ['e-ross']);
    expect(classify).toHaveBeenCalledWith('{"employeeQuery":"Mike"}', { companyId: 'co-1' });
  });

  it('finds the choice among every match, not only the five that were offered', async () => {
    const newer = [1, 2, 3, 4, 5].map((n) => titled(`t-new-${n}`, `Login page ${n}`));
    const { read } = paletteFor('close_ticket', {
      tickets: [
        ...newer,
        titled('t-login', 'Login', { description: 'It ends in a crash.' }),
        titled('t-export', 'Export', { description: 'Another crash.' }),
      ],
    });
    expect(question(await read({ ticketQuery: 'crash' })).options).toEqual(['Login', 'Export']);
    // The text now says "Login", which five newer tickets contain as well.
    expect(question(await read({ ticketQuery: 'Login' })).optionIds).toEqual(
      newer.map((t) => t.id),
    );
    expect(answer(await read({ ticketQuery: 'Login' }, ['t-login'])).entities).toEqual({
      ticketId: 't-login',
    });
  });

  it('does not offer a meeting that has ended', async () => {
    const { read } = paletteFor('end_meeting');
    expect(question(await read({ meetingQuery: 'launch' })).optionIds).toEqual(['m-1', 'm-2']);
    expect(question(await read({ meetingQuery: 'Launch plan' })).optionIds).toEqual(['m-1', 'm-2']);
  });
});

describe('matches with the same name', () => {
  const date = (time: number) =>
    new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(time);

  it('says the job title of each person, in the option and in the summary', async () => {
    const { read } = paletteFor('create_ticket');
    const command = { title: 'login crash', assigneeQuery: 'Sarah' };
    expect(question(await read(command))).toMatchObject({
      options: ['Sarah Chen', 'Sarah Chen'],
      optionDetails: ['Designer', 'Engineer'],
    });
    expect(answer(await read(command, ['e-sarah-1'])).summary).toBe(
      'File ticket: login crash, assigned to Sarah Chen (Designer)',
    );
    expect(answer(await read(command, ['e-sarah-2'])).summary).toBe(
      'File ticket: login crash, assigned to Sarah Chen (Engineer)',
    );
  });

  it('says it for a manager, and before someone is fired or promoted', async () => {
    const sarah = ['e-sarah-2'];
    const summary = async (intent: IntentName, entities: Entities) =>
      answer(await paletteFor(intent).read(entities, sarah)).summary;

    expect(
      await summary('hire_employee', { roleQuery: 'UX Designer', managerQuery: 'Sarah' }),
    ).toBe('Hire a UX Designer reporting to Sarah Chen (Engineer)');
    expect(await summary('fire_employee', { employeeQuery: 'Sarah' })).toBe(
      'Fire Sarah Chen (Engineer)?',
    );
    expect(
      await summary('promote_employee', { employeeQuery: 'Sarah', newRoleQuery: 'QA Lead' }),
    ).toBe('Promote Sarah Chen (Engineer) to QA Lead?');
  });

  it('adds the day someone was hired when the job title repeats too', async () => {
    const { read } = paletteFor('fire_employee', {
      employees: [
        named('e-1', 'Sarah Chen', 'Engineer', DEC_3),
        named('e-2', 'Sarah Chen', 'Engineer', DEC_4),
      ],
    });
    const { optionDetails } = question(await read({ employeeQuery: 'Sarah Chen' }));
    expect(optionDetails).toEqual([
      `Engineer, hired ${date(DEC_3)}`,
      `Engineer, hired ${date(DEC_4)}`,
    ]);
    expect(answer(await read({ employeeQuery: 'Sarah Chen' }, ['e-2'])).summary).toBe(
      `Fire Sarah Chen (Engineer, hired ${date(DEC_4)})?`,
    );
  });

  it('says the status and the date of each ticket', async () => {
    const tickets = [
      titled('t-1', 'Login', { status: 'in-progress' }),
      titled('t-2', 'Login', { status: 'done', createdAt: DEC_4 }),
      titled('t-3', 'Login page'),
    ];
    const { read } = paletteFor('assign_ticket', { tickets });
    const command = { ticketQuery: 'login', employeeQuery: 'Mike Ross' };
    expect(question(await read(command)).optionDetails).toEqual([
      `in progress, filed ${date(DEC_3)}`,
      `done, filed ${date(DEC_4)}`,
      '',
    ]);
    expect(answer(await read(command, ['t-2'])).summary).toBe(
      `Assign ticket "Login" (done, filed ${date(DEC_4)}) to Mike Ross`,
    );
    expect(answer(await read(command, ['t-3'])).summary).toBe(
      'Assign ticket "Login page" to Mike Ross',
    );
    const closing = paletteFor('close_ticket', { tickets });
    expect(answer(await closing.read({ ticketQuery: 'login' }, ['t-1'])).summary).toBe(
      `Close ticket "Login" (in progress, filed ${date(DEC_3)})?`,
    );
  });
});
