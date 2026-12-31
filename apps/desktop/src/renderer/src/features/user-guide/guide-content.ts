import type { UserGuideRole } from '@team-x/shared-types';

import { ALL_ROLES, OWNER_AND_BUILDER } from './guide-tasks.js';
import type { GuideAction, GuideSection } from './guide-types.js';

export { GUIDE_TASKS } from './guide-tasks.js';

const OWNER_AND_OPERATOR: UserGuideRole[] = ['owner', 'operator'];

export const GUIDE_ACTIONS: GuideAction[] = [
  {
    id: 'open-settings-providers',
    label: 'Open Providers',
    kind: 'settings',
    section: 'providers',
  },
  {
    id: 'open-settings-enhanced-ai',
    label: 'Open Enhanced AI',
    kind: 'settings',
    section: 'enhanced-ai',
  },
  {
    id: 'open-settings-extensions',
    label: 'Open Extensions',
    kind: 'settings',
    section: 'extensions',
  },
  {
    id: 'open-settings-memory',
    label: 'Open Memory Limits',
    kind: 'settings',
    section: 'memory',
  },
  {
    id: 'open-settings-portability',
    label: 'Open Portability',
    kind: 'settings',
    section: 'portability',
  },
  { id: 'open-settings', label: 'Open Settings', kind: 'view', view: 'settings' },
  { id: 'open-hire-dialog', label: 'Hire Someone', kind: 'hire' },
  { id: 'open-org', label: 'Open Org', kind: 'view', view: 'org' },
  {
    id: 'open-mission-control',
    label: 'Open Mission Control',
    kind: 'view',
    view: 'dashboard',
    dashboardSubview: 'cards',
  },
  {
    id: 'open-dashboard-timeline',
    label: 'Open Timeline',
    kind: 'view',
    view: 'dashboard',
    dashboardSubview: 'timeline',
  },
  {
    id: 'open-dashboard-stream',
    label: 'Open Stream',
    kind: 'view',
    view: 'dashboard',
    dashboardSubview: 'stream',
  },
  {
    id: 'open-dashboard-floor',
    label: 'Open Floor',
    kind: 'view',
    view: 'dashboard',
    dashboardSubview: 'floor',
  },
  {
    id: 'open-command-history',
    label: 'Open Commands',
    kind: 'view',
    view: 'dashboard',
    dashboardSubview: 'commands',
  },
  { id: 'open-chat', label: 'Open Chat', kind: 'view', view: 'chat' },
  { id: 'open-tickets', label: 'Open Tickets', kind: 'view', view: 'tickets' },
  {
    id: 'open-project-kanban',
    label: 'Open Projects',
    kind: 'view',
    view: 'projects',
    projectsSubview: 'kanban',
  },
  {
    id: 'open-project-goals',
    label: 'Open Goals',
    kind: 'view',
    view: 'projects',
    projectsSubview: 'goals',
  },
  {
    id: 'open-project-schedule',
    label: 'Open Schedule',
    kind: 'view',
    view: 'projects',
    projectsSubview: 'schedule',
  },
  { id: 'open-meetings', label: 'Open Meetings', kind: 'view', view: 'meetings' },
  { id: 'open-files', label: 'Open Files', kind: 'view', view: 'files' },
  { id: 'open-models', label: 'Open Models', kind: 'view', view: 'models' },
  { id: 'open-telemetry', label: 'Open Telemetry', kind: 'view', view: 'telemetry' },
  { id: 'open-audit', label: 'Open Audit', kind: 'view', view: 'audit' },
  {
    id: 'open-autonomy-approvals',
    label: 'Open Approvals',
    kind: 'view',
    view: 'autonomy',
    autonomySubview: 'approvals',
  },
  {
    id: 'open-autonomy-budgets',
    label: 'Open Budgets',
    kind: 'view',
    view: 'autonomy',
    autonomySubview: 'budgets',
  },
  {
    id: 'open-autonomy-routines',
    label: 'Open Routines',
    kind: 'view',
    view: 'autonomy',
    autonomySubview: 'routines',
  },
  {
    id: 'open-autonomy-runtimes',
    label: 'Open Runtimes',
    kind: 'view',
    view: 'autonomy',
    autonomySubview: 'runtimes',
  },
  {
    id: 'open-autonomy-artifacts',
    label: 'Open Artifacts',
    kind: 'view',
    view: 'autonomy',
    autonomySubview: 'artifacts',
  },
  {
    id: 'open-autonomy-memory',
    label: 'Open Memory',
    kind: 'view',
    view: 'autonomy',
    autonomySubview: 'memory',
  },
  {
    id: 'open-autonomy-access',
    label: 'Open Access',
    kind: 'view',
    view: 'autonomy',
    autonomySubview: 'access',
  },
  {
    id: 'open-autonomy-improvement',
    label: 'Open Improve',
    kind: 'view',
    view: 'autonomy',
    autonomySubview: 'improvement',
  },
  {
    id: 'open-autonomy-benchmarks',
    label: 'Open Benchmarks',
    kind: 'view',
    view: 'autonomy',
    autonomySubview: 'benchmarks',
  },
  {
    id: 'open-autonomy-doctor',
    label: 'Open Doctor',
    kind: 'view',
    view: 'autonomy',
    autonomySubview: 'doctor',
  },
];

export const GUIDE_ROLE_LABELS: Record<UserGuideRole, string> = {
  owner: 'Owner',
  operator: 'Operator',
  builder: 'Builder',
};

export const GUIDE_ROLE_DESCRIPTIONS: Record<UserGuideRole, string> = {
  owner: 'Sets the workspace up and decides what employees may do and spend.',
  operator: 'Runs the daily work: tickets, projects, meetings and chat.',
  builder: 'Extends the workspace with skills, tool servers, runtimes and permissions.',
};

/** Topics of one category stand together: the list prints a heading when the category changes. */
export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'getting-started',
    title: 'Getting started',
    summary: 'From an empty workspace to a first piece of finished work.',
    category: 'Start here',
    roles: ALL_ROLES,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Team-X runs a company of AI employees on your computer. You hire people, give them work, and check what they did. Four steps get you there.',
      },
      {
        kind: 'steps',
        items: [
          'Add a provider in Settings, Providers. Ollama runs on this machine and needs no key. A cloud provider needs its key, which is kept in your system keychain. Test the connection before you rely on it.',
          'Hire an employee. Press Hire at the top of the team list on the right, choose a role and type a name.',
          'Create a ticket and assign it. The employee starts as soon as the ticket is filed. A new workspace is on Safe: for files or commands, first choose Standard in Settings, Extensions.',
          'Watch Mission Control. It shows who is working, what is waiting and what is blocked.',
        ],
      },
      {
        kind: 'paragraph',
        text: 'The checklist under each topic keeps track for you. Lines about providers, employees, extensions and permissions fill in by themselves. The others are done when you open the place they name, or when you mark them done. Progress is saved for each workspace.',
      },
      {
        kind: 'callout',
        title: 'How to read the lamps',
        text: 'Green is running or healthy. Blue is live. Amber is waiting. Red is a fault. A dark lamp is idle. A lamp that blinks needs you, and stops once you open it. Cyan displays show what Team-X reports. Amber displays hold what you set.',
      },
    ],
    taskIds: ['provider-ready', 'employee-ready', 'dashboard-reviewed'],
    actionIds: ['open-tickets'],
  },
  {
    id: 'operating-model',
    title: 'How the company works',
    summary: 'What each kind of thing is for, and where it lives.',
    category: 'Start here',
    roles: ALL_ROLES,
    blocks: [
      {
        kind: 'paragraph',
        text: 'An employee has a role, a manager, a model to run on and a memory of past work. The workspace owns everything around them, so decisions, files and costs are still there when a conversation ends.',
      },
      {
        kind: 'terms',
        items: [
          { term: 'Chat', text: 'A question or a quick instruction to one employee.' },
          {
            term: 'Ticket',
            text: 'One piece of work with an owner, a status, people, files and a discussion.',
          },
          { term: 'Project', text: 'Tickets that finish together, with a lead and a target date.' },
          { term: 'Goal', text: 'What the company wants to achieve, measured by its projects.' },
          { term: 'Meeting', text: 'Several employees talking one agenda through, with minutes.' },
          { term: 'Routine', text: 'A ticket that opens again on a schedule.' },
        ],
      },
      {
        kind: 'callout',
        title: 'When in doubt, file a ticket',
        text: 'Anything that must be assigned, remembered or checked later belongs in a ticket. Chat is for the message, the ticket is for the work.',
      },
    ],
    taskIds: ['operating-model-understood'],
    actionIds: ['open-tickets', 'open-chat'],
  },
  {
    id: 'workspaces-and-companies',
    title: 'Workspaces',
    summary: 'Keep separate companies apart, and move between them.',
    category: 'Start here',
    roles: ALL_ROLES,
    blocks: [
      {
        kind: 'paragraph',
        text: 'A workspace is one company with its own employees, tickets, projects, files, settings, memory and log. Nothing is shared between two workspaces. The name at the top left of the window shows which one is open, and pressing it opens the list.',
      },
      {
        kind: 'terms',
        items: [
          { term: 'Create', text: 'Start blank, or from a template you saved or imported.' },
          {
            term: 'Settings',
            text: 'Name, slug, finish and default provider. The slug is the short name used in file names.',
          },
          {
            term: 'Archive',
            text: 'Takes a workspace off the list and stops its routines. Messages that wait for an answer are dropped, and so is a schedule entry whose time comes before you restore the workspace. Its data stays on this computer. Settings, Data lists archived workspaces and restores them.',
          },
          { term: 'Delete', text: 'Removes the workspace and everything in it. There is no undo.' },
        ],
      },
      {
        kind: 'callout',
        tone: 'warning',
        title: 'Back up before you delete',
        text: 'Make a backup in Settings, Data, or export the workspace there, if it holds anything you may want again.',
      },
    ],
    taskIds: ['workspace-model-reviewed'],
    actionIds: ['open-settings-portability'],
  },
  {
    id: 'providers-and-runtime-readiness',
    title: 'Providers and limits',
    summary: 'Give employees a model to run on, and decide how hard they may run.',
    category: 'Setup',
    roles: ALL_ROLES,
    blocks: [
      {
        kind: 'paragraph',
        text: 'A provider is a service that runs models: Ollama on this machine, or a cloud service such as Anthropic, OpenAI, Google AI, Groq or OpenRouter. An employee uses the provider in their own profile, or else the workspace default. If that one cannot be used, the work stops and says why: no other provider takes its place.',
      },
      {
        kind: 'paragraph',
        text: 'Two settings decide which providers may be used. A provider has to be switched on, and its privacy tier has to be allowed in Settings, Privacy.',
      },
      {
        kind: 'terms',
        items: [
          { term: 'Local Only', text: "Local-tier providers, but not Ollama's cloud models." },
          {
            term: 'Open-Source Cloud',
            text: 'Local models, and cloud services that run open models.',
          },
          { term: 'All Providers', text: 'No limit.' },
        ],
      },
      {
        kind: 'paragraph',
        text: 'How much runs at once is set in Settings, App. Lean runs two jobs, Hybrid four and Full eight. Automatic picks one of them from your hardware. Steps, tokens and seconds per run are set in Settings, Agents.',
      },
      {
        kind: 'callout',
        tone: 'warning',
        title: 'If nobody answers',
        text: 'Check, in this order: the provider is switched on, its connection test passes, its model name is right, and the privacy tier allows it. The failed reply in Chat gives the reason.',
      },
    ],
    taskIds: ['provider-ready'],
    actionIds: ['open-settings'],
  },
  {
    id: 'local-models',
    title: 'Local models',
    summary: 'Download, load and measure models on this computer.',
    category: 'Setup',
    roles: OWNER_AND_BUILDER,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Models manages GGUF model files and runs them with the llama.cpp server that comes with Team-X.',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'Library',
            text: 'Models from single files and watched folders. Select one to set its prompt, tune it or run a benchmark.',
          },
          { term: 'Discover', text: 'Search Hugging Face and download model files.' },
          {
            term: 'Endpoints',
            text: 'Model servers already running on your network, such as LM Studio or vLLM. Public addresses are refused.',
          },
          {
            term: 'Runtime',
            text: 'Your graphics card, the download folder, and how many models stay loaded at once.',
          },
        ],
      },
      {
        kind: 'callout',
        tone: 'warning',
        title: 'Employees cannot use these yet',
        text: 'A model loaded here is for testing and measuring. To keep employees on this machine, add Ollama in Settings, Providers and set the privacy tier to Local Only. In Ollama, set the context length to 16,384 or more: with the usual 4,096 tokens, an employee has almost no room left to answer.',
      },
    ],
    taskIds: [],
    actionIds: ['open-models', 'open-settings-providers'],
  },
  {
    id: 'enhanced-ai-capabilities',
    title: 'Retrieval and Enhanced AI',
    summary: 'Let employees find what the company already knows.',
    category: 'Setup',
    roles: ALL_ROLES,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Retrieval looks up related messages, meeting minutes, tickets, goals, projects and files for each run and adds the best matches to the prompt. The Copilot can search them too. It does nothing until you choose an embedding provider and a model in Settings, Providers and restart Team-X. From then on, all of these go to that provider, files with their names and text, and employees and the Copilot can get passages of any file, attached to a ticket or not. Of a file that can hold passwords, such as .env, credentials.json or secrets.yaml, the text stays out, and they get only the name. Restart Team-X also after you choose another one: until then the old one still gets them. When you switch that one off or remove it, it gets nothing more. Once you use one again, press Rebuild in Settings, Providers, under Search index: it adds what was written in between.',
      },
      {
        kind: 'paragraph',
        text: 'Enhanced AI builds on retrieval and does nothing until that runs. Its switches apply to every workspace.',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'Query expansion',
            text: 'Also searches for reworded versions of each question.',
          },
          {
            term: 'Split at headings',
            text: 'Indexes by heading, paragraph and code block. Rebuild the index to apply it to what is already there.',
          },
          { term: 'Long-term memory', text: 'Keeps facts from one conversation for the next.' },
          {
            term: 'Knowledge graph',
            text: 'Links the people, projects and terms that keep coming up.',
          },
        ],
      },
      {
        kind: 'callout',
        title: 'Switch them on one at a time',
        text: 'Each one adds model calls. Run a normal ticket after each change and compare the spend in Telemetry, Cost.',
      },
    ],
    taskIds: [],
    actionIds: ['open-settings-enhanced-ai', 'open-telemetry'],
  },
  {
    id: 'settings-privacy-backup',
    title: 'Settings and backups',
    summary: 'Where each setting is, and how to get everything back.',
    category: 'Setup',
    roles: ALL_ROLES,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Settings save by themselves, and each plate says when it has. A number outside its range is moved to the nearest one allowed.',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'Providers',
            text: 'Model services, retrieval, the search index and Enhanced AI.',
          },
          { term: 'Agents', text: 'Run limits, task planning, memory and the Copilot.' },
          { term: 'Privacy', text: 'The privacy tier, and a preview of remote access.' },
          { term: 'Extensions', text: 'Skills, MCP servers, permissions and autonomy.' },
          { term: 'Data', text: 'Backups, export and import, templates, and Paperclip.' },
          { term: 'App', text: 'Updates, performance and how many jobs run at once.' },
        ],
      },
      {
        kind: 'paragraph',
        text: 'A backup holds every workspace and every file in the vault. Restoring one replaces everything here and restarts Team-X.',
      },
      {
        kind: 'callout',
        tone: 'warning',
        title: 'Make a backup first',
        text: 'Do it before an update, an import, or any change you are not sure about. Team-X does not make backups for you.',
      },
    ],
    taskIds: ['settings-reviewed'],
    actionIds: ['open-settings-providers'],
  },
  {
    id: 'hiring-and-org-chart',
    title: 'Hiring and the org chart',
    summary: 'Build the team, and decide who reports to whom.',
    category: 'People',
    roles: ALL_ROLES,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Team-X comes with more than fifty roles, from chief executive to specialist. A role brings its own instructions, and its level decides whether the employee may plan work for others.',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'Hire',
            text: 'Choose a role, give the person a name, and pick a manager if they have one.',
          },
          { term: 'Details', text: 'Change the name, title, role, manager, provider or model.' },
          { term: 'Promote', text: 'Give someone a new role. Their title follows it.' },
          {
            term: 'Reports to',
            text: 'Drag a person onto their new manager, or choose the manager from the list. A manager must be more senior. The CEO can manage anyone.',
          },
          {
            term: 'Fire',
            text: 'Takes the employee off the staff list. You type their name to confirm. Their open tickets, projects and planned work become unassigned. Their reports move up to their manager, or to the top of the chart if there is none. Past work keeps their name.',
          },
        ],
      },
      {
        kind: 'callout',
        title: 'Start small',
        text: 'One lead and one specialist are enough to begin. Hire more when tickets keep waiting, because every employee who works also costs tokens.',
      },
    ],
    taskIds: ['employee-ready', 'org-chart-reviewed'],
  },
  {
    id: 'chat-threads-copilot',
    title: 'Chat and the Copilot',
    summary: 'Talk to one employee, read along with others, and ask about the whole company.',
    category: 'People',
    roles: OWNER_AND_OPERATOR,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Select someone in the team list to talk to them. Ctrl Enter sends. If they are still writing, your message waits and is answered next. Stop ends the reply early. When nothing is being written, it gives up the messages that wait, which then stay in the chat but are not sent again.',
      },
      {
        kind: 'paragraph',
        text: 'Chat lists every conversation in the workspace: yours, the Copilot’s, those of tickets and meetings, and those between employees. You can read the last kind, but not write in it.',
      },
      {
        kind: 'paragraph',
        text: 'The Copilot watches the workspace and points out risks, cost and stalled work. Open it with Ctrl Shift K. You can filter its insights, dismiss them, act on them, save them as CSV or JSON, or ask it a question. The answer opens in Chat.',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'Spelling',
            text: 'Right-click a misspelled word for suggestions, or to add it to the dictionary.',
          },
          {
            term: 'Queue',
            text: 'The pad at the top of the window collects messages from employees, blocked tickets, review requests and reminders of the workspace that is open.',
          },
        ],
      },
      {
        kind: 'callout',
        title: 'Move work out of chat',
        text: 'If an answer leads to work, file a ticket for it. A chat message has no owner, status or due date.',
      },
    ],
    taskIds: ['chat-flow-reviewed'],
  },
  {
    id: 'meetings-and-collaboration',
    title: 'Meetings',
    summary: 'Put several employees in one conversation and keep the minutes.',
    category: 'People',
    roles: OWNER_AND_OPERATOR,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Call a meeting when several people have to settle something together. Write the agenda as the decision you need, choose a chair and pick who attends. Everyone speaks once, the chair first, and once more each time you interject.',
      },
      {
        kind: 'paragraph',
        text: 'You can interject at any time. When you end the meeting, the chair writes the minutes. If the chair’s model cannot be reached, the minutes hold the transcript instead.',
      },
      {
        kind: 'callout',
        title: 'Turn decisions into tickets',
        text: 'Minutes record what was agreed. Nobody starts work on it until there is a ticket.',
      },
    ],
    taskIds: ['meeting-flow-reviewed'],
    actionIds: ['open-tickets'],
  },
  {
    id: 'mission-control',
    title: 'Mission Control',
    summary: 'See what is running, waiting and stuck right now.',
    category: 'Daily work',
    roles: ALL_ROLES,
    blocks: [
      {
        kind: 'paragraph',
        text: 'The Dashboard opens on Mission Control. Its readouts count live runs, employees at work, open and blocked tickets, approvals and runtimes. Select one to go to what it counts. Show decides which panels are visible, and each workspace remembers its own choice.',
      },
      {
        kind: 'terms',
        items: [
          { term: 'Timeline', text: 'Everything the workspace did, newest first.' },
          { term: 'Stream', text: 'What working employees are writing, side by side.' },
          { term: 'Floor', text: 'Every employee at a desk, with who is busy and who is idle.' },
          {
            term: 'Commands',
            text: 'The latest commands from the palette, and how each one ended.',
          },
        ],
      },
      {
        kind: 'paragraph',
        text: 'The panel for proactive mode decides whether employees pick up open work without being asked. It has to be allowed for all workspaces first, in Settings, Extensions.',
      },
      {
        kind: 'callout',
        title: 'Look here first and last',
        text: 'Open Mission Control when you start and before you stop. Blocked tickets and waiting approvals do not move without you.',
      },
    ],
    taskIds: ['dashboard-reviewed'],
    actionIds: ['open-dashboard-timeline', 'open-dashboard-stream', 'open-dashboard-floor'],
  },
  {
    id: 'command-palette',
    title: 'Command palette',
    summary: 'Say what you want in one line, from anywhere.',
    category: 'Daily work',
    roles: OWNER_AND_OPERATOR,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Press Ctrl K and type what you need, such as “hire a senior backend engineer” or “assign the login bug to Priya”, then Enter. The palette shows how it read the command, and Enter again runs it. The text goes to your model provider when you press Enter, never while you type. Escape closes the palette.',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'Missing details',
            text: 'The palette asks for them, and offers choices when there are several matches.',
          },
          {
            term: 'Confirmation',
            text: 'Firing, promoting, closing a ticket and ending a meeting wait until you confirm.',
          },
          {
            term: 'Larger requests',
            text: 'The Copilot works through them step by step while you watch. It asks first when the request would change something.',
          },
          { term: 'Recall', text: 'Up and Down bring back earlier commands.' },
          {
            term: 'Going places',
            text: 'Type /show and the name of a view, such as /show tickets.',
          },
        ],
      },
      {
        kind: 'callout',
        tone: 'warning',
        title: 'Read the name before you confirm',
        text: 'The palette asks before it fires or closes, but it cannot know that you meant somebody else.',
      },
    ],
    taskIds: ['command-palette-reviewed'],
  },
  {
    id: 'tickets-and-projects',
    title: 'Tickets',
    summary: 'Give work an owner, follow it, and know when it is finished.',
    category: 'Daily work',
    roles: OWNER_AND_OPERATOR,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Tickets stand on a board with four lanes: Open, In progress, Blocked and Done. Drag one to change its status, or select it to open its status, people, files and discussion.',
      },
      {
        kind: 'paragraph',
        text: 'A good ticket says what is needed, why, and how you will know it is finished. An assigned employee starts as soon as it is filed. A due date also shows in the Schedule.',
      },
      {
        kind: 'paragraph',
        text: 'Your comment on a ticket wakes the assignee, everyone listed under People, and every employee who has written in its discussion. Someone you remove from People stays off the ticket until you add them again or give them the ticket.',
      },
      {
        kind: 'callout',
        title: 'Give them the material',
        text: 'Attach files from the vault so employees work from the real text. Their provider or runtime gets the last four text files, about 1,200 tokens in all. They cannot read PDF, Word, Excel or images, and of a file that can hold passwords they get only the name: every file with .env in its name, except .envelope, and data files with the word credential, secret, password, token, API key or service account in the name, such as credentials.json and passwords.txt. A model can be fooled by orders inside a file: keep files from strangers away from employees who may open web pages or run commands.',
      },
    ],
    taskIds: ['ticket-queue-reviewed'],
    actionIds: ['open-files'],
  },
  {
    id: 'projects-goals-schedule',
    title: 'Projects and goals',
    summary: 'Tie tickets to an outcome and a date.',
    category: 'Daily work',
    roles: OWNER_AND_OPERATOR,
    blocks: [
      {
        kind: 'terms',
        items: [
          {
            term: 'Board',
            text: 'Projects by status. Each one has a lead, a priority, a target date and its tickets.',
          },
          {
            term: 'Goals',
            text: 'What the company is trying to achieve. Progress is the share of a goal’s projects that are completed.',
          },
          {
            term: 'Schedule',
            text: 'One week at a time, with overdue entries first. Due dates of tickets, projects and goals appear by themselves.',
          },
        ],
      },
      {
        kind: 'paragraph',
        text: 'Use Schedule Work to add a task, deadline, milestone or reminder of your own. Give it a reminder date, and it shows in your Queue at that time. The Queue shows reminders of the workspace that is open. If you assign it, the employee is woken at the start time and reads the entry as it is then. Open an entry to edit it, mark it done or delete it. The last two also call off its work, if that has not started.',
      },
      {
        kind: 'callout',
        title: 'Dates come from the source',
        text: 'To move a ticket’s due date, change the ticket. The Schedule only shows it.',
      },
    ],
    taskIds: ['project-flow-reviewed', 'schedule-reviewed'],
    actionIds: ['open-project-goals'],
  },
  {
    id: 'files-and-deliverables',
    title: 'Files',
    summary: 'Keep source material and finished documents where everyone can use them.',
    category: 'Daily work',
    roles: OWNER_AND_OPERATOR,
    blocks: [
      {
        kind: 'paragraph',
        text: 'The vault holds what you upload and what employees make. Search looks for whole words in names, tags and the contents of text files. It does not look into PDF, Word, Excel or images, nor into files that can hold passwords, such as .env, credentials.json and secrets.yaml, unless an older version added them.',
      },
      {
        kind: 'paragraph',
        text: 'When the workspace is on Standard or Advanced, employees can write text, Markdown, CSV, JSON, HTML, Word, Excel and PowerPoint files. A request for an older Office format gives you the current one.',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'Verify',
            text: 'Reads the file again and compares it with the fingerprint taken when it was added.',
          },
          { term: 'Attach', text: 'Add a file to a ticket from the ticket itself.' },
          {
            term: 'Artifacts',
            text: 'In Autonomy: reports, decisions and other outputs, each with the work it came from.',
          },
        ],
      },
      {
        kind: 'callout',
        title: 'Open the file',
        text: 'An employee saying a document is ready is not proof. Look at it before you close the ticket.',
      },
    ],
    taskIds: ['file-vault-reviewed'],
    actionIds: ['open-autonomy-artifacts'],
  },
  {
    id: 'extensions-and-authority',
    title: 'Extensions and permissions',
    summary: 'Teach employees new skills, give them tools, and set what they may touch.',
    category: 'Control',
    roles: OWNER_AND_BUILDER,
    blocks: [
      {
        kind: 'terms',
        items: [
          {
            term: 'Skill',
            text: 'A way of working, written down once. Install one from a folder, GitHub or a web address. When it says Needs review, read what it asks for, then switch it on.',
          },
          {
            term: 'MCP server',
            text: 'A program that offers tools, such as access to files or a database. It stays off until you switch it on, unless New extensions is set to Autonomous.',
          },
        ],
      },
      {
        kind: 'paragraph',
        text: 'An extension asks for the folders and capabilities it wants. Those requests wait for you in Settings, Extensions and in Autonomy, Approvals. A preset sets the limits for the whole workspace, and what you approve comes on top. A new workspace starts on Safe.',
      },
      {
        kind: 'terms',
        items: [
          { term: 'Safe', text: 'May read Documents. No shell, no writing.' },
          {
            term: 'Standard',
            text: 'Reads and writes in Documents, Desktop and Downloads, and runs shell commands.',
          },
          { term: 'Advanced', text: 'Every capability, in the folders you add yourself.' },
        ],
      },
      {
        kind: 'paragraph',
        text: 'The CEO can run shell commands and git on Standard, on Advanced, and in an older workspace without a preset. Turn off "CEO may run shell commands" to keep both from them. Nobody else is affected.',
      },
      {
        kind: 'callout',
        tone: 'warning',
        title: 'Working is not the same as safe',
        text: 'A passed connection test only means the server answers. Read what an extension asks for, and remove permissions you no longer need.',
      },
    ],
    taskIds: ['extensions-installed', 'authority-reviewed'],
    actionIds: ['open-autonomy-approvals'],
  },
  {
    id: 'autonomy-control-plane',
    title: 'Autonomy',
    summary: 'Supervise work that runs without you.',
    category: 'Control',
    roles: OWNER_AND_BUILDER,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Mission Control shows what is happening. Autonomy shows what is allowed to happen, and lets you change it.',
      },
      {
        kind: 'terms',
        items: [
          { term: 'Approvals', text: 'Decisions waiting on you.' },
          { term: 'Budgets', text: 'Spend limits, with warnings and hard stops.' },
          { term: 'Routines', text: 'Work that opens a ticket on a schedule.' },
          { term: 'Runtimes', text: 'Where work runs, and who runs where.' },
          { term: 'Artifacts', text: 'Reports, deliverables and other outputs.' },
          { term: 'Memory', text: 'What a thread remembers, and what its next run is told.' },
          { term: 'Access', text: 'Who can supervise this workspace.' },
          {
            term: 'Improve',
            text: 'Scans recent failures and stalled tickets, and opens one ticket for each pattern.',
          },
          {
            term: 'Bench',
            text: 'Replays fixed scenarios to check recovery, duplicate work and spend. Nothing is charged.',
          },
          {
            term: 'Doctor',
            text: 'Checks the database, backups, runtimes, secrets, tool servers, providers and budgets for faults.',
          },
        ],
      },
      {
        kind: 'callout',
        title: 'Before you leave it running',
        text: 'Run Doctor, fix what it lists under “Fix first”, and make sure a budget is set. Then let employees work overnight.',
      },
    ],
    taskIds: ['improvement-loop-reviewed'],
    actionIds: ['open-autonomy-doctor', 'open-autonomy-benchmarks'],
  },
  {
    id: 'runtimes-routines-access',
    title: 'Runtimes and routines',
    summary: 'Choose where work runs, what repeats, and who may supervise.',
    category: 'Control',
    roles: OWNER_AND_BUILDER,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Employees run inside Team-X on your providers unless you assign them another runtime: a program on this machine, an HTTP service, Codex, Claude Code or Cursor. Check a runtime before you assign anyone to it. While work runs there, Team-X shows its last sign of life and which ticket it holds.',
      },
      {
        kind: 'paragraph',
        text: 'A routine opens the same ticket every few minutes, every day or every week. Press Run Now to try it once before you switch it on.',
      },
      {
        kind: 'paragraph',
        text: 'Access lists who can supervise the workspace and what each role may approve. Today that is you, on this machine.',
      },
      {
        kind: 'callout',
        tone: 'warning',
        title: 'Invites and the cloud link are previews',
        text: 'An invite is recorded here but not sent, and it cannot be accepted from another machine. Linking a workspace reserves its ids and uploads nothing.',
      },
    ],
    taskIds: ['runtime-posture-reviewed', 'autonomy-access-reviewed'],
    actionIds: ['open-autonomy-routines'],
  },
  {
    id: 'budgets-approvals-governance',
    title: 'Budgets and approvals',
    summary: 'Set limits on spend, and decide what needs your word.',
    category: 'Control',
    roles: OWNER_AND_BUILDER,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Spending has no limit until you set one. A budget covers one month and applies to the company, an employee, a runtime or a routine. Work without a known price is not counted, so it cannot reach the cap.',
      },
      {
        kind: 'terms',
        items: [
          { term: 'Warn at', text: 'A share of the cap. Work goes on.' },
          { term: 'Ask me above', text: 'Past it, you decide. Without it, the cap is final.' },
          { term: 'Monthly cap', text: 'Work charged to the budget stops once it is spent.' },
          {
            term: 'Pause',
            text: 'Optional. Stops the whole company when the cap is reached.',
          },
        ],
      },
      {
        kind: 'paragraph',
        text: 'Approvals collects everything that waits for you: permission requests, spend over a budget, and planned handoffs. Give a reason when you deny. It is kept with the decision in the audit log.',
      },
      {
        kind: 'callout',
        title: 'Find out why before you raise a cap',
        text: 'A reached cap is the budget doing its job. Look at the charges first, then decide.',
      },
    ],
    taskIds: ['budget-governance-reviewed', 'routine-governance-reviewed'],
    actionIds: ['open-telemetry'],
  },
  {
    id: 'long-run-memory',
    title: 'Memory',
    summary: 'See what a long conversation still knows, and what it has let go.',
    category: 'Control',
    roles: OWNER_AND_BUILDER,
    blocks: [
      {
        kind: 'paragraph',
        text: 'A model can read only so much at once. Team-X keeps the latest messages whole, condenses older ones, and packs both into a fixed number of tokens for each run.',
      },
      {
        kind: 'terms',
        items: [
          { term: 'Digest', text: 'A short summary of the thread, rewritten as it grows.' },
          {
            term: 'Checkpoint',
            text: 'Left when a run finishes, stops or is blocked, so the next one can pick up there.',
          },
          {
            term: 'Sent with the next run',
            text: 'What the employee will be told, part by part, and what did not fit.',
          },
        ],
      },
      {
        kind: 'paragraph',
        text: 'The limits are in Settings, Agents: how much context each turn gets, how many recent messages stay whole, and how many checkpoints are listed.',
      },
      {
        kind: 'callout',
        title: 'If an employee repeats themselves',
        text: 'Open the thread in Autonomy, Memory. A digest that is behind, or a part left out for lack of room, is the usual reason.',
      },
    ],
    taskIds: ['memory-engine-reviewed'],
    actionIds: ['open-settings-memory'],
  },
  {
    id: 'portability-sharing',
    title: 'Export and import',
    summary: 'Move a workspace to another machine, or reuse the way it is set up.',
    category: 'Control',
    roles: OWNER_AND_BUILDER,
    blocks: [
      {
        kind: 'terms',
        items: [
          {
            term: 'Whole workspace',
            text: 'Everything except its secrets, to move it to another machine.',
          },
          {
            term: 'Template',
            text: 'How it is set up, without its goals, projects and tickets. New workspaces can start from it.',
          },
        ],
      },
      {
        kind: 'paragraph',
        text: 'Import reads a package file or a GitHub address and shows what is in it before it changes anything. An import always creates a new workspace, so nothing you have is overwritten.',
      },
      {
        kind: 'paragraph',
        text: 'Coming from Paperclip? Choose its export folder under Import from Paperclip, save the result as a package, then review and import it.',
      },
      {
        kind: 'callout',
        tone: 'warning',
        title: 'Keys stay behind',
        text: 'A package never contains secrets. The import lists the ones it needs, and you enter them again.',
      },
    ],
    taskIds: ['portability-reviewed'],
  },
  {
    id: 'telemetry-and-audit',
    title: 'Telemetry and audit',
    summary: 'Check what was used, what it cost, and who did what.',
    category: 'Check',
    roles: ALL_ROLES,
    blocks: [
      {
        kind: 'terms',
        items: [
          { term: 'Company', text: 'Runs, tokens, spend and speed for the whole workspace.' },
          { term: 'Employees', text: 'The same for each person. Select a heading to sort by it.' },
          { term: 'Cost', text: 'Spend by provider and by model, for the period you choose.' },
        ],
      },
      {
        kind: 'paragraph',
        text: 'Audit records every action, who took it and when. Entries cannot be edited, and go only when the workspace is deleted. Filter by event type, by who acted and by date, then export what you see as CSV or JSON.',
      },
      {
        kind: 'callout',
        title: 'Work backwards',
        text: 'Find the event where something went wrong in Audit, then read the ones before it. The cause is usually a changed setting, a missing permission or a reached cap.',
      },
    ],
    taskIds: ['telemetry-reviewed', 'audit-reviewed'],
  },
  {
    id: 'troubleshooting',
    title: 'When something is wrong',
    summary: 'The usual causes, and where to look for each.',
    category: 'Check',
    roles: ALL_ROLES,
    blocks: [
      {
        kind: 'paragraph',
        text: 'Check first that the right workspace is open. If you cannot place the problem, run Autonomy, Doctor. It checks everything below in one go.',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'No reply',
            text: 'The provider is off, its key or model name is wrong, or the privacy tier blocks it.',
          },
          {
            term: 'Ticket stands still',
            text: 'Nobody is assigned, the assignee has too many tickets, or a budget has been spent.',
          },
          {
            term: 'Extension does nothing',
            text: 'It is off, or a permission it needs was never approved. Look in Settings, Extensions.',
          },
          {
            term: 'Routine did not run',
            text: 'It is switched off, or a budget or an approval holds it back.',
          },
          {
            term: 'File is missing',
            text: 'Look in Files, then in the ticket, then in Autonomy, Artifacts.',
          },
          {
            term: 'Search misses things',
            text: 'Retrieval has no provider or model, is off or too strict, or the index needs a rebuild.',
          },
          {
            term: 'Copilot is silent',
            text: 'It is not watching this workspace, or its topics are switched off. Look in Settings, Agents.',
          },
        ],
      },
    ],
    taskIds: ['audit-reviewed'],
    actionIds: ['open-autonomy-doctor', 'open-settings-providers'],
  },
  {
    id: 'quick-reference',
    title: 'Keys and places',
    summary: 'The short version, for when you know the app.',
    category: 'Check',
    roles: ALL_ROLES,
    blocks: [
      {
        kind: 'terms',
        items: [
          { term: 'Ctrl K', text: 'Command palette.' },
          { term: 'Ctrl Shift K', text: 'Copilot.' },
          { term: 'Ctrl Enter', text: 'Send a message.' },
          { term: 'Up and Down', text: 'Earlier commands, in the palette.' },
          { term: 'Escape', text: 'Close the open dialog or drawer.' },
        ],
      },
      {
        kind: 'terms',
        items: [
          { term: 'Start work', text: 'Tickets, or Ctrl K.' },
          { term: 'See work', text: 'Dashboard.' },
          { term: 'Plan work', text: 'Projects.' },
          { term: 'Decide', text: 'Autonomy, Approvals.' },
          { term: 'Check cost', text: 'Telemetry.' },
          { term: 'Check history', text: 'Audit.' },
          { term: 'Change the rules', text: 'Settings.' },
        ],
      },
      { kind: 'paragraph', text: 'On a Mac, use the Command key in place of Ctrl.' },
    ],
    taskIds: [],
    actionIds: ['open-mission-control', 'open-settings'],
  },
];
