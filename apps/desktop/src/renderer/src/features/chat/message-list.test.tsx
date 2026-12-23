/** @vitest-environment jsdom */
import '@/components/console/test-setup';

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MessageList } from './message-list.js';

import { employee, message } from '@/test/harness';

beforeEach(() => {
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

const list = (props: Partial<Parameters<typeof MessageList>[0]>) =>
  render(
    <MessageList
      messages={[]}
      streamingText=""
      isStreaming={false}
      employeeName="Ada Reyes"
      {...props}
    />,
  );

describe('MessageList', () => {
  it('leaves out replies that came back blank', () => {
    list({
      messages: [
        message({ id: 'a', authorKind: 'user', authorId: 'user', content: 'Any news?' }),
        message({ id: 'b', content: '  ' }),
        message({ id: 'c' }),
      ],
    });
    expect(screen.getByText('Any news?')).toBeInTheDocument();
    expect(screen.getByText('The build is green.')).toBeInTheDocument();
    expect(document.querySelectorAll('article')).toHaveLength(2);
  });

  it('shows a reply as it is written', () => {
    const { rerender } = list({ isStreaming: true });
    expect(screen.getByText('Ada Reyes is thinking')).toBeInTheDocument();
    rerender(
      <MessageList messages={[]} streamingText="So far" isStreaming employeeName="Ada Reyes" />,
    );
    expect(screen.getByText('So far')).toBeInTheDocument();
    expect(screen.getByText('Writing')).toBeInTheDocument();
  });

  it('names the authors when several people talk, including those who left', () => {
    list({
      isAgentThread: true,
      employees: [employee()],
      messages: [message({ id: 'a' }), message({ id: 'b', authorId: 'gone', content: 'Bye.' })],
    });
    expect(screen.getByText('Ada Reyes')).toBeInTheDocument();
    expect(screen.getByText('Former employee')).toBeInTheDocument();
  });
});
