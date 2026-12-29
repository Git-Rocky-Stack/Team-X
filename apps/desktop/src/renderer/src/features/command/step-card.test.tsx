/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import type { AgentStepPayload } from '@team-x/shared-types';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StepCard } from './step-card.js';

import { useAppStore } from '@/store/app-store.js';
import { installBridge, renderView, ticket } from '@/test/harness';

const TICKET_ID = '0123456789abcdef';

function show(kind: AgentStepPayload['kind'], data: object) {
  installBridge({ tickets: { list: async () => [ticket({ id: TICKET_ID, title: 'Fix login' })] } });
  useAppStore.setState({ companyId: 'co-1' });
  return renderView(
    <StepCard step={{ stepIndex: 0, kind, data } as unknown as AgentStepPayload} />,
  );
}

describe('steps about a ticket', () => {
  it.each([
    ['delegation_made', { ticketId: TICKET_ID, assigneeName: 'Ada' }],
    ['review_pending', { ticketId: TICKET_ID, outcome: 'pending' }],
  ] as const)('%s names the ticket', async (kind, data) => {
    const { container } = show(kind, data);
    expect(await screen.findByText('Fix login')).toBeInTheDocument();
    expect(container).not.toHaveTextContent(TICKET_ID.slice(0, 8));
  });

  it('a ticket that was filed shows its title and no id', () => {
    const { container } = show('ticket_created', { ticketId: TICKET_ID, title: 'New one' });
    expect(screen.getByText('New one')).toBeInTheDocument();
    expect(container).not.toHaveTextContent(TICKET_ID.slice(0, 8));
  });
});

it('the last step of a run that failed says why, in red', () => {
  show('error', { reason: 'provider_error', message: 'The model is out of order.' });
  expect(screen.getByText('Error')).toHaveAttribute('data-lamp', 'fault');
  expect(screen.getByText('The model is out of order.')).toBeVisible();
});
