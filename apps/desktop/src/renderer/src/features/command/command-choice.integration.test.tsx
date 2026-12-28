/**
 * @vitest-environment jsdom
 *
 * The palette, the IPC handler, the command service, the resolver and the slot
 * filler together: a person types a command, picks, and sees what will run.
 * Only the model is a stand-in, which reads each sentence with a pattern.
 */
import '@/components/console/test-setup';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type IntentClassifier,
  type IntentName,
  createEntityResolver,
  createSlotFiller,
} from '@team-x/intelligence';
import type { Employee, RoleSpec, Ticket } from '@team-x/shared-types';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { buildCommandHandlers } from '../../../../main/ipc/command-handlers.js';
import { createCommandService } from '../../../../main/services/command-service.js';

import { CommandPalette } from './command-palette.js';

const SENTENCES: [RegExp, IntentName][] = [
  [/^file a ticket for (?<title>.+) and assign it to (?<assigneeQuery>.+)$/i, 'create_ticket'],
  [/^file a ticket for (?<title>.+)$/i, 'create_ticket'],
  [/^file a (?<priority>\S+) bug for (?<assigneeQuery>[^:]+): (?<title>.+)$/i, 'create_ticket'],
  [/^hire an? (?<roleQuery>.+) reporting to (?<managerQuery>.+)$/i, 'hire_employee'],
  [/^assign the (?<ticketQuery>.+) to (?<employeeQuery>.+)$/i, 'assign_ticket'],
  [/^close the (?<ticketQuery>.+?)( ticket)?$/i, 'close_ticket'],
  [/^let (?<employeeQuery>.+) go$/i, 'fire_employee'],
];

const classify: IntentClassifier['classify'] = async (rawText) => {
  for (const [sentence, intent] of SENTENCES) {
    const found = sentence.exec(rawText)?.groups;
    if (!found) continue;
    // A model can name someone the sentence only describes.
    const entities = rawText.includes('our new hire')
      ? { ...found, assigneeQuery: 'Mike' }
      : { ...found };
    return { intent, entities, confidence: 0.9, missingSlots: [], rawText };
  }
  throw new Error(`no pattern for: ${rawText}`);
};

const person = (id: string, name: string, title: string) => ({ id, name, title }) as Employee;
const ticket = (id: string, title: string, description = '') =>
  ({ id, title, description, status: 'open', priority: 'medium', createdAt: 0 }) as Ticket;
const role = (id: string, name: string, level: string) =>
  ({ frontmatter: { id, name, level } }) as RoleSpec;

const EMPLOYEES = [
  person('e-mike', 'Mike', 'Support Lead'),
  person('e-ross', 'Mike Ross', 'Backend Engineer'),
  person('e-chen', 'Mike Chen', 'Designer'),
  person('e-sarah-1', 'Sarah Chen', 'Designer'),
  person('e-sarah-2', 'Sarah Chen', 'QA Engineer'),
];
const TICKETS = [
  ...[1, 2, 3, 4, 5].map((n) => ticket(`t-${n}`, `Login page ${n}`)),
  ticket('t-login', 'Login', 'It ends in a crash.'),
  ticket('t-export', 'Export', 'A crash as well.'),
];

const handlers = buildCommandHandlers({
  commandService: createCommandService({
    classifier: { classify },
    slotFiller: createSlotFiller(),
    resolver: createEntityResolver({
      listEmployees: async () => EMPLOYEES,
      getTicketById: async () => null,
      searchTickets: async (query) =>
        TICKETS.filter(({ title, description }) =>
          `${title} ${description}`.toLowerCase().includes(query.toLowerCase()),
        ),
      searchVault: async () => [],
      listRoles: async () => [
        role('ux', 'UX Designer', 'senior'),
        role('ui', 'UI Designer', 'senior'),
      ],
      listMeetings: async () => [],
      getActiveMeeting: async () => null,
    }),
    // Reading a command calls none of these.
    handlers: {} as never,
    historyRepo: {} as never,
    bus: {} as never,
  }),
  agenticLoopService: {} as never,
});

afterEach(cleanup);

it.each<{ typed: string; picks: string[]; shown: string; summary: string }>([
  {
    typed: 'File a ticket for the login crash and assign it to Mike',
    picks: ['Mike Ross'],
    shown: 'File a ticket for the login crash and assign it to Mike Ross',
    summary: 'File ticket: the login crash, assigned to Mike Ross',
  },
  {
    typed: 'File a ticket for the login crash and assign it to MIKE',
    picks: ['Mike'],
    shown: 'File a ticket for the login crash and assign it to Mike',
    summary: 'File ticket: the login crash, assigned to Mike',
  },
  {
    typed: "File a ticket for Mike's laptop and assign it to Mike",
    picks: ['Mike Chen'],
    shown: "File a ticket for Mike's laptop and assign it to Mike Chen",
    summary: "File ticket: Mike's laptop, assigned to Mike Chen",
  },
  {
    typed: 'File a ticket for the crash our new hire saw',
    picks: ['Mike Ross'],
    shown: 'File a ticket for the crash our new hire saw',
    summary: 'File ticket: the crash our new hire saw, assigned to Mike Ross',
  },
  {
    typed: 'File a P0 bug for Mike: login page blank',
    picks: ['Mike Ross'],
    shown: 'File a P0 bug for Mike Ross: login page blank',
    summary: 'File ticket: login page blank, critical priority, assigned to Mike Ross',
  },
  {
    typed: 'Hire a designer reporting to Mike',
    picks: ['UI Designer', 'Mike Ross'],
    shown: 'Hire a UI Designer reporting to Mike Ross',
    summary: 'Hire a UI Designer reporting to Mike Ross',
  },
  {
    typed: 'Assign the export to Sarah',
    picks: ['Sarah Chen QA Engineer'],
    shown: 'Assign the export to Sarah Chen',
    summary: 'Assign ticket "Export" to Sarah Chen (QA Engineer)',
  },
  {
    typed: 'Close the crash ticket',
    picks: ['Login'],
    shown: 'Close the Login ticket',
    summary: 'Close ticket "Login"?',
  },
  {
    typed: 'Let Sarah Chen go',
    picks: ['Sarah Chen Designer'],
    shown: 'Let Sarah Chen go',
    summary: 'Fire Sarah Chen (Designer)?',
  },
])('$typed: $picks', async ({ typed, picks, shown, summary }) => {
  const execute = vi.fn();
  (window as unknown as { teamx: unknown }).teamx = {
    command: { parse: handlers['command.parse'], execute, history: async () => [] },
    events: { onDashboard: () => () => undefined },
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CommandPalette open onOpenChange={() => undefined} companyId="co-1" />
    </QueryClientProvider>,
  );
  const input = screen.getByRole('textbox', { name: 'Command input' });
  fireEvent.change(input, { target: { value: typed } });
  fireEvent.keyDown(input, { key: 'Enter' });
  for (const name of picks) {
    fireEvent.click(await screen.findByRole('button', { name }));
  }
  expect(await screen.findByText(summary)).toBeInTheDocument();
  expect(input).toHaveValue(shown);
  expect(execute).not.toHaveBeenCalled();
});
