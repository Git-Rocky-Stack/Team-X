/** @vitest-environment jsdom */
import './test-setup';

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { MessageComposer } from './index';

function setup(props: Partial<Parameters<typeof MessageComposer>[0]> = {}) {
  const onSend = vi.fn();
  render(<MessageComposer label="Message Ada" submitLabel="Send" onSend={onSend} {...props} />);
  return { onSend, field: screen.getByRole('textbox', { name: 'Message Ada' }) };
}

describe('MessageComposer', () => {
  it('sends trimmed text with Ctrl Enter; Enter alone starts a new line', async () => {
    const { onSend, field } = setup();
    await userEvent.type(field, ' first{Enter}second ');
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(onSend).toHaveBeenCalledExactlyOnceWith('first\nsecond', expect.any(Function));
  });

  it('keeps the text until it has been sent', async () => {
    const { onSend, field } = setup();
    await userEvent.type(field, 'hello');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(field).toHaveValue('hello');
    expect(field).toHaveFocus();
    const sent = onSend.mock.calls[0]?.[1] as () => void;
    act(sent);
    expect(field).toHaveValue('');
  });

  it.each([
    ['added below', ' and more', 'and more'],
    ['changed', '{Backspace}{Backspace}p', 'help'],
  ])('keeps what was %s while the message was on its way', async (_label, typed, left) => {
    const { onSend, field } = setup();
    await userEvent.type(field, 'hello');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await userEvent.type(field, typed);
    act(onSend.mock.calls[0]?.[1] as () => void);
    expect(field).toHaveValue(left);
  });

  it('has nothing to send while empty or already sending', async () => {
    const { field } = setup({ pending: true });
    await userEvent.type(field, 'hello{Control>}{Enter}{/Control}');
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  });

  it('shows why a message was not sent', () => {
    setup({ error: new Error('The provider is offline.') });
    expect(screen.getByRole('alert')).toHaveTextContent('The provider is offline.');
  });
});
