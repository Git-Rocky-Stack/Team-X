import { useState } from 'react';

import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { Input } from '@/components/ui/input.js';

export interface EndpointValues {
  name: string;
  baseUrl: string;
}

interface EndpointDialogProps {
  mode: 'add' | 'edit';
  initial?: EndpointValues;
  pending: boolean;
  /** The service explains why it refused an address; its words are shown as they are. */
  error: unknown;
  onSubmit: (values: EndpointValues) => void;
  onClose: () => void;
}

export function EndpointDialog({
  mode,
  initial = { name: '', baseUrl: '' },
  pending,
  error,
  onSubmit,
  onClose,
}: EndpointDialogProps) {
  const [values, setValues] = useState(initial);
  const name = values.name.trim();
  const baseUrl = values.baseUrl.trim();

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={mode === 'add' ? 'Add endpoint' : 'Edit endpoint'}
      description="A model server that is already running on your network."
      submitLabel={mode === 'add' ? 'Add' : 'Save'}
      pendingLabel={mode === 'add' ? 'Adding…' : 'Saving…'}
      pending={pending}
      canSubmit={name !== '' && baseUrl !== ''}
      onSubmit={() => onSubmit({ name, baseUrl })}
      error={error}
    >
      <Field label="Name" htmlFor="endpoint-name">
        <Input
          id="endpoint-name"
          autoComplete="off"
          value={values.name}
          onChange={(event) => setValues({ ...values, name: event.target.value })}
        />
      </Field>
      <Field
        label="Address"
        htmlFor="endpoint-url"
        hint={
          <>
            It must be on your own network: this computer, a private IP address, a{' '}
            <code>.local</code> name or a plain host name. Public addresses are refused.
          </>
        }
      >
        <Input
          id="endpoint-url"
          autoComplete="off"
          placeholder="http://192.168.1.50:1234"
          value={values.baseUrl}
          onChange={(event) => setValues({ ...values, baseUrl: event.target.value })}
        />
      </Field>
    </FormDialog>
  );
}
