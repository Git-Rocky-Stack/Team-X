/**
 * What a rendered test of a view needs: the preload bridge, a query client,
 * and records to show. Import `@/components/console/test-setup` first.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  ChatMessage,
  Company,
  DashboardEvent,
  Employee,
  ScheduleItem,
  TeamXApi,
  Thread,
  Ticket,
} from '@team-x/shared-types';
import { act, render, renderHook } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';

import { useDashboardEvents } from '@/hooks/use-dashboard-events.js';
import { useEventRefresh } from '@/hooks/use-event-refresh.js';
import { useAppStore } from '@/store/app-store.js';

type Stubs = { [Area in keyof TeamXApi]?: { [method: string]: unknown } };

/**
 * Puts a preload bridge on `window` and resets the store. Calls a test does not
 * stub never settle, so the parts it does not care about stay in their loading
 * state.
 */
export function installBridge(stubs: Stubs = {}) {
  useAppStore.setState(useAppStore.getInitialState(), true);
  const listeners = new Set<(event: DashboardEvent) => void>();
  const pending = () => new Promise<never>(() => undefined);
  const area = (methods: object = {}): object =>
    new Proxy(methods, {
      get: (target, method) => {
        if (method in target) return Reflect.get(target, method);
        // `localGguf.library.list` and its like are one level deeper.
        return Object.assign(pending.bind(null), {
          list: pending,
          status: pending,
          inventory: pending,
        });
      },
    });
  const events = {
    onDashboard: (listener: (event: DashboardEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const bridge = new Proxy({} as TeamXApi, {
    get: (_target, name: keyof TeamXApi) =>
      area(name === 'events' ? { ...events, ...stubs.events } : stubs[name]),
  });
  (window as unknown as { teamx: TeamXApi }).teamx = bridge;

  return {
    /** Sends an event the way the main process does. */
    emit: (event: Partial<DashboardEvent>) =>
      act(() => {
        for (const listener of listeners) listener(event as DashboardEvent);
      }),
  };
}

/** Listens to main-process events the way `App` does for every view. */
function Listeners({ children }: { children: ReactNode }) {
  useDashboardEvents();
  useEventRefresh();
  return children;
}

function queryWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

/** Renders one view as the app shows it: with a query client, and events reaching it. */
export function renderView(view: ReactElement) {
  const Query = queryWrapper();
  return render(view, {
    wrapper: ({ children }) => (
      <Query>
        <Listeners>{children}</Listeners>
      </Query>
    ),
  });
}

/** Renders `App`, which listens to events itself. */
export const renderApp = (app: ReactElement) => render(app, { wrapper: queryWrapper() });

export const renderQueryHook = <Result,>(hook: () => Result) =>
  renderHook(hook, { wrapper: queryWrapper() });

export function employee(over: Partial<Employee> = {}): Employee {
  return {
    id: 'emp-ada',
    companyId: 'co-1',
    roleId: 'chief-technology-officer',
    roleMdSha: 'a'.repeat(64),
    level: 'officer',
    name: 'Ada Reyes',
    title: 'Chief Technology Officer',
    status: 'idle',
    createdAt: 1_700_000_000_000,
    ...over,
  };
}

export function company(over: Partial<Company> = {}): Company {
  return {
    id: 'co-1',
    name: 'Northwind',
    slug: 'northwind',
    status: 'running',
    icon: null,
    theme: 'dark',
    createdAt: 1_700_000_000_000,
    settings: {},
    ...over,
  };
}

export function ticket(over: Partial<Ticket> = {}): Ticket {
  return {
    id: 'tick-1',
    companyId: 'co-1',
    title: 'Fix the login page',
    description: '',
    status: 'open',
    priority: 'medium',
    assigneeId: 'emp-ada',
    reporterId: 'user',
    reporterKind: 'user',
    labelsJson: '[]',
    dependenciesJson: '[]',
    slaHours: null,
    dueAt: null,
    threadId: null,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    closedAt: null,
    ...over,
  };
}

/** A direct conversation between the user and Ada, unless told otherwise. */
export function thread(over: Partial<Thread> = {}): Thread {
  return {
    id: 'thread-1',
    companyId: 'co-1',
    kind: 'dm',
    subject: null,
    createdBy: 'user',
    createdAt: 1_700_000_000_000,
    lastMessageAt: 1_700_000_000_000,
    members: [
      { memberId: 'user', memberKind: 'user' },
      { memberId: 'emp-ada', memberKind: 'employee' },
    ],
    ...over,
  };
}

/** An entry the user scheduled, without a reminder. */
export function scheduleEntry(over: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id: 'item-1',
    companyId: 'co-1',
    title: 'Review the launch',
    description: '',
    kind: 'task',
    status: 'scheduled',
    priority: 'medium',
    startsAt: 1_700_000_000_000,
    endsAt: null,
    reminderAt: null,
    ticketId: null,
    projectId: null,
    goalId: null,
    assigneeId: null,
    wakeupRequestId: null,
    sourceKind: 'manual',
    sourceId: null,
    createdById: 'user',
    createdByKind: 'user',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    completedAt: null,
    ...over,
  };
}

export function message(over: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-1',
    threadId: 'thread-1',
    authorId: 'emp-ada',
    authorKind: 'employee',
    content: 'The build is green.',
    createdAt: 1_700_000_000_000,
    ...over,
  };
}
