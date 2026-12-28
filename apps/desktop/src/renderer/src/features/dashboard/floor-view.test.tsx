/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { FloorView } from './floor-view.js';

import { useAppStore } from '@/store/app-store.js';
import { employee, installBridge, renderView, ticket } from '@/test/harness';

const person = (name: string, over: Parameters<typeof employee>[0] = {}) =>
  employee({ id: name.toLowerCase(), name, ...over });

it('says what everyone is doing, and shows it at each desk', async () => {
  installBridge({
    tickets: { list: async () => [ticket({ assigneeId: 'bo', status: 'blocked' })] },
  });
  useAppStore.setState({
    companyId: 'co-1',
    employeeLive: {
      cy: { status: 'thinking', currentStream: '', lastThreadId: null, lastMessageId: null },
      // A turn that has ended leaves this behind. It must not cover the error.
      ada: { status: 'idle', currentStream: '', lastThreadId: null, lastMessageId: null },
    },
  });
  renderView(
    <FloorView
      employees={[
        person('Ada', { status: 'error' }),
        person('Bo'),
        person('Cy', { status: 'error' }),
        person('Di'),
        person('Ed'),
      ]}
    />,
  );
  expect(
    await screen.findByText('1 employee working, 1 with an error, 1 blocked, 2 idle.'),
  ).toBeVisible();
  const lampOf = (name: string) =>
    screen.getByRole('button', { name: new RegExp(`^${name},`) }).querySelector('[data-lamp]');
  expect(lampOf('Ada')).toHaveTextContent('Error');
  expect(lampOf('Bo')).toHaveTextContent('Blocked');
  expect(lampOf('Cy')).toHaveTextContent('Working');
  expect(lampOf('Di')).toHaveTextContent('Idle');
});
