/** @vitest-environment jsdom */
import '../console/test-setup';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Field } from './field';
import { FormDialog } from './form-dialog';
import { Input } from './input';

function setup(props: Partial<Parameters<typeof FormDialog>[0]> = {}) {
  const onSubmit = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="File a ticket"
      description="Give someone a piece of work."
      submitLabel="File ticket"
      pendingLabel="Filing…"
      pending={false}
      canSubmit
      onSubmit={onSubmit}
      {...props}
    >
      <Field label="Title" htmlFor="title" hint="Shown on the board.">
        <Input id="title" />
      </Field>
    </FormDialog>,
  );
  return { onSubmit, onOpenChange };
}

describe('FormDialog', () => {
  it('submits from the keyboard', async () => {
    const { onSubmit } = setup();
    expect(screen.getByRole('dialog', { name: 'File a ticket' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Title'), 'Fix login{Enter}');
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('waits for the required fields', async () => {
    const { onSubmit } = setup({ canSubmit: false });
    expect(screen.getByRole('button', { name: 'File ticket' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Title'), '{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('cannot be submitted twice', () => {
    setup({ pending: true });
    expect(screen.getByRole('button', { name: 'Filing…' })).toBeDisabled();
  });

  it('stays open and says why it failed', () => {
    setup({ error: new Error('The title is taken.') });
    expect(screen.getByRole('alert')).toHaveTextContent('The title is taken.');
  });

  it('closes on Cancel and on Escape', async () => {
    const { onOpenChange } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.keyboard('{Escape}');
    expect(onOpenChange.mock.calls).toEqual([[false], [false]]);
  });
});
