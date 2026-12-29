import { useState } from 'react';

import { type McpServerDraft, buildMcpConfig } from './mcp-config.js';

import { Lamp } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormDialog } from '@/components/ui/form-dialog.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { Textarea } from '@/components/ui/textarea.js';
import {
  useAddMcpServer,
  useInstallMcpTemplate,
  useMcpTemplates,
  useTestMcpConnection,
} from '@/hooks/use-extensions.js';
import { useExtensionsSettings } from '@/hooks/use-settings.js';
import { errorMessage } from '@/lib/errors.js';
import { plural } from '@/lib/format.js';

interface ImportMcpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
}

const EMPTY_FORM = {
  mode: 'template' as 'template' | 'manual',
  templateId: '',
  name: '',
  transport: 'stdio' as 'stdio' | 'sse',
  command: '',
  args: '',
  env: '',
  url: '',
};

export function ImportMcpDialog({ open, onOpenChange, companyId }: ImportMcpDialogProps) {
  const templatesQuery = useMcpTemplates(companyId);
  const extensions = useExtensionsSettings();
  const addServer = useAddMcpServer(companyId);
  const installTemplate = useInstallMcpTemplate(companyId);
  const [form, setForm] = useState(EMPTY_FORM);
  const [configError, setConfigError] = useState<unknown>(null);

  const templates = templatesQuery.data ?? [];
  const template = templates.find((entry) => entry.id === form.templateId) ?? templates[0];
  const manual = form.mode === 'manual';
  const connectable = (form.transport === 'sse' ? form.url : form.command).trim().length > 0;

  function update(changes: Partial<typeof EMPTY_FORM>) {
    setForm((current) => ({ ...current, ...changes }));
    setConfigError(null);
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      setForm(EMPTY_FORM);
      setConfigError(null);
      addServer.reset();
      installTemplate.reset();
    }
    onOpenChange(next);
  }

  function handleSubmit() {
    const done = { onSuccess: () => handleOpenChange(false) };
    if (!manual) {
      if (template) installTemplate.mutate({ companyId, templateId: template.id }, done);
      return;
    }
    try {
      const configJson = buildMcpConfig(form);
      addServer.mutate(
        { companyId, name: form.name.trim(), transport: form.transport, configJson },
        done,
      );
    } catch (error) {
      setConfigError(error);
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={handleOpenChange}
      title="Add MCP server"
      description={`Gives employees in this workspace the tools the server offers. ${
        extensions.data?.autonomyMode === 'autonomous'
          ? 'It starts at once, because New extensions is set to Autonomous.'
          : 'It stays off until you switch it on.'
      }`}
      submitLabel="Add server"
      pendingLabel="Adding…"
      pending={addServer.isPending || installTemplate.isPending}
      canSubmit={
        manual
          ? form.name.trim().length > 0 && connectable
          : Boolean(template && !template.installed)
      }
      onSubmit={handleSubmit}
      error={manual ? (configError ?? addServer.error) : installTemplate.error}
    >
      <Field label="Start from" htmlFor="mcp-import-mode">
        <NativeSelect
          id="mcp-import-mode"
          value={form.mode}
          onChange={(event) => update({ mode: event.target.value as typeof form.mode })}
        >
          <option value="template">A built-in template</option>
          <option value="manual">My own server</option>
        </NativeSelect>
      </Field>

      {manual ? (
        <ManualFields form={form} update={update} connectable={connectable} />
      ) : (
        <>
          <Field
            label="Template"
            htmlFor="mcp-template"
            hint={
              template
                ? template.installed
                  ? 'Already added to this workspace.'
                  : `Uses ${plural(template.requestedCapabilities.length, 'capability', 'capabilities')}. Source: ${template.sourceRef}`
                : undefined
            }
          >
            <NativeSelect
              id="mcp-template"
              value={template?.id ?? ''}
              onChange={(event) => update({ templateId: event.target.value })}
              disabled={templates.length === 0}
            >
              {templates.length === 0 ? (
                <option value="">
                  {templatesQuery.isLoading ? 'Loading templates' : 'No templates available'}
                </option>
              ) : (
                templates.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))
              )}
            </NativeSelect>
          </Field>
          {templatesQuery.isError ? (
            <FormError
              error={`Templates could not be loaded. ${errorMessage(templatesQuery.error)}`}
            />
          ) : null}
        </>
      )}
    </FormDialog>
  );
}

interface ManualFieldsProps {
  form: McpServerDraft & { name: string };
  update: (changes: Partial<McpServerDraft & { name: string }>) => void;
  connectable: boolean;
}

function ManualFields({ form, update, connectable }: ManualFieldsProps) {
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Name" htmlFor="mcp-name">
          <Input
            id="mcp-name"
            value={form.name}
            onChange={(event) => update({ name: event.target.value })}
            placeholder="Project files"
          />
        </Field>
        <Field label="Runs" htmlFor="mcp-transport">
          <NativeSelect
            id="mcp-transport"
            value={form.transport}
            onChange={(event) =>
              update({ transport: event.target.value as McpServerDraft['transport'] })
            }
          >
            <option value="stdio">On this machine</option>
            <option value="sse">At an address</option>
          </NativeSelect>
        </Field>
      </div>

      {form.transport === 'stdio' ? (
        <>
          <Field
            label="Command"
            htmlFor="mcp-command"
            hint="The full path of a program listed in mcp-allowlist.json."
          >
            <Input
              id="mcp-command"
              value={form.command}
              onChange={(event) => update({ command: event.target.value })}
              placeholder={'C:\\Program Files\\nodejs\\node.exe'}
              spellCheck={false}
            />
          </Field>
          <Field label="Arguments" htmlFor="mcp-args" hint="One per line, or separated by commas.">
            <Textarea
              id="mcp-args"
              rows={3}
              value={form.args}
              onChange={(event) => update({ args: event.target.value })}
              placeholder={'C:\\Servers\\files\\index.js\nC:\\Projects'}
              spellCheck={false}
            />
          </Field>
          <Field label="Environment" htmlFor="mcp-env" hint="Optional. Variables as JSON.">
            <Textarea
              id="mcp-env"
              rows={2}
              value={form.env}
              onChange={(event) => update({ env: event.target.value })}
              placeholder={'{"API_TOKEN": "value"}'}
              spellCheck={false}
            />
          </Field>
        </>
      ) : (
        <Field label="Address" htmlFor="mcp-url">
          <Input
            id="mcp-url"
            value={form.url}
            onChange={(event) => update({ url: event.target.value })}
            placeholder="https://example.com/sse"
            spellCheck={false}
          />
        </Field>
      )}
      <ConnectionTest draft={form} disabled={!connectable} />
    </>
  );
}

/** Tries the connection as typed. The result is dropped once anything changes. */
function ConnectionTest({ draft, disabled }: { draft: McpServerDraft; disabled: boolean }) {
  const test = useTestMcpConnection();
  const [tested, setTested] = useState<McpServerDraft | null>(null);
  const [configError, setConfigError] = useState<unknown>(null);
  const current = tested === draft;
  const result = current ? test.data : undefined;
  const failure = current
    ? (configError ??
      test.error ??
      (result && !result.ok ? (result.error ?? 'The server did not answer.') : null))
    : null;

  function runTest() {
    setTested(draft);
    setConfigError(null);
    test.reset();
    try {
      test.mutate({ transport: draft.transport, configJson: buildMcpConfig(draft) });
    } catch (error) {
      setConfigError(error);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={runTest}
        disabled={disabled || test.isPending}
      >
        {test.isPending ? 'Testing…' : 'Test connection'}
      </Button>
      {result?.ok ? (
        <Lamp label={`Connected, ${plural(result.toolCount ?? 0, 'tool')}`} tone="go" />
      ) : null}
      <FormError error={failure} />
    </div>
  );
}
