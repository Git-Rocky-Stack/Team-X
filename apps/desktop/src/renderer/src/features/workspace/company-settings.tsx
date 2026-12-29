import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CompaniesUpdateRequest, Company } from '@team-x/shared-types';
import { type FormEvent, useState } from 'react';

import { WorkspaceIdentityFields, WorkspaceThemeField } from './workspace-fields.js';
import {
  NO_FIELD_ERRORS,
  normalizeTheme,
  slugTakenError,
  validateWorkspace,
} from './workspace-rules.js';

import { SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmButton } from '@/components/ui/confirm-button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet.js';
import { useProviderOptions } from '@/features/settings/use-provider-options.js';
import { changeCachedCompany } from '@/hooks/use-update-company.js';
import { errorMessage } from '@/lib/errors.js';
import { ipc } from '@/lib/ipc.js';
import { useAppStore } from '@/store/app-store.js';

const APP_DEFAULT = { value: '', label: 'Use the app default' };

interface CompanySettingsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  company: Company | null;
}

export function CompanySettings({ open, onOpenChange, company }: CompanySettingsProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent data-company-settings-panel="">
        <SheetHeader>
          <SheetTitle>Workspace settings</SheetTitle>
          <SheetDescription>
            {company ? `What ${company.name} is called and how it looks.` : 'Nothing is open.'}
          </SheetDescription>
        </SheetHeader>
        {company ? (
          <div className="-mx-1 min-h-0 flex-1 space-y-6 overflow-y-auto p-1">
            {/* Keyed so another workspace never inherits what was typed for this one. */}
            <GeneralForm key={company.id} company={company} />
            <RemoveWorkspace
              key={`${company.id}-remove`}
              company={company}
              onRemoved={() => onOpenChange(false)}
            />
          </div>
        ) : (
          <SubviewState state="empty" title="No workspace selected" />
        )}
      </SheetContent>
    </Sheet>
  );
}

function GeneralForm({ company }: { company: Company }) {
  const queryClient = useQueryClient();
  const providerOptions = useProviderOptions(company.settings.defaultProviderId ?? '', APP_DEFAULT);
  const update = useMutation({
    mutationFn: (req: CompaniesUpdateRequest) => ipc.companies.update(req),
  });

  const [name, setName] = useState(company.name);
  const [slug, setSlug] = useState(company.slug);
  const [icon, setIcon] = useState(company.icon ?? '');
  const [theme, setTheme] = useState(normalizeTheme(company.theme));
  const [providerId, setProviderId] = useState(company.settings.defaultProviderId ?? '');
  const [fieldErrors, setFieldErrors] = useState(NO_FIELD_ERRORS);
  const [submitError, setSubmitError] = useState<string | null>(null);

  /** The "Saved" word stands only for what is on screen now. */
  function edit<T>(set: (next: T) => void) {
    return (next: T) => {
      set(next);
      update.reset();
    };
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (update.isPending) return;
    const invalid = validateWorkspace(name, slug);
    setFieldErrors(invalid ?? NO_FIELD_ERRORS);
    setSubmitError(null);
    if (invalid) return;

    const changes = {
      companyId: company.id,
      name: name.trim(),
      slug,
      icon: icon.trim() || null,
      theme,
      settings: { theme, defaultProviderId: providerId || null },
    };
    try {
      await update.mutateAsync(changes);
    } catch (error) {
      const message = errorMessage(error, 'The workspace was not saved.');
      const taken = slugTakenError(message);
      if (taken) setFieldErrors({ name: null, slug: taken });
      else setSubmitError(message);
      return;
    }
    changeCachedCompany(queryClient, changes);
    queryClient.invalidateQueries({ queryKey: ['companies'] });
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <WorkspaceIdentityFields
        form="company-settings"
        name={name}
        slug={slug}
        errors={fieldErrors}
        onNameChange={edit(setName)}
        onSlugChange={edit(setSlug)}
      />
      <Field
        label="Icon"
        htmlFor="company-settings-icon"
        hint="Travels with exports. Team-X itself shows the name."
      >
        <Input
          id="company-settings-icon"
          value={icon}
          onChange={(event) => edit(setIcon)(event.target.value)}
          placeholder="Optional"
          maxLength={16}
          data-company-settings-field="icon"
        />
      </Field>
      <WorkspaceThemeField form="company-settings" value={theme} onChange={edit(setTheme)} />
      <Field
        label="Default provider"
        htmlFor="company-settings-provider"
        hint="Runs everyone who has no provider in their own profile. If it cannot be used, their work stops and says why."
      >
        <NativeSelect
          id="company-settings-provider"
          value={providerId}
          onChange={(event) => edit(setProviderId)(event.target.value)}
          data-company-settings-field="defaultProviderId"
        >
          {providerOptions.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div data-company-settings-error={submitError ? 'submit' : undefined}>
        <FormError error={submitError} />
      </div>
      <div className="flex items-center justify-end gap-4">
        <output className="text-caption text-muted-foreground">
          {update.isSuccess ? 'Saved' : ''}
        </output>
        <Button
          type="submit"
          size="sm"
          disabled={update.isPending || name.trim().length === 0 || slug.length === 0}
          data-company-settings-save=""
        >
          {update.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}

/** Archive and delete. Both leave the workspace, so another one has to open. */
function RemoveWorkspace({ company, onRemoved }: { company: Company; onRemoved: () => void }) {
  const queryClient = useQueryClient();
  const setCompanyId = useAppStore((s) => s.setCompanyId);
  const [confirmName, setConfirmName] = useState('');

  function leave() {
    const remaining = (queryClient.getQueryData<Company[]>(['companies']) ?? []).filter(
      (entry) => entry.id !== company.id,
    );
    queryClient.setQueryData<Company[]>(['companies'], remaining);
    setCompanyId(remaining.find((entry) => entry.status !== 'archived')?.id ?? null);
    onRemoved();
    queryClient.invalidateQueries({ queryKey: ['companies'] });
  }
  const archive = useMutation({
    mutationFn: () => ipc.companies.archive(company.id),
    onSuccess: leave,
  });
  const remove = useMutation({
    mutationFn: () => ipc.companies.delete({ companyId: company.id }),
    onSuccess: leave,
  });
  const busy = archive.isPending || remove.isPending;

  return (
    <section className="space-y-4">
      <div className="milled-line" />
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-body-strong">Archive</h3>
          <p className="text-caption text-muted-foreground">
            Takes the workspace off the list and drops the messages that wait for an answer. You can
            restore the workspace in Settings, Data.
          </p>
        </div>
        <ConfirmButton
          label="Archive"
          confirmLabel="Archive workspace"
          pendingLabel="Archiving…"
          pending={busy}
          onConfirm={() => archive.mutate()}
          data-company-settings-archive=""
        />
      </div>
      <details className="tray px-4 py-3">
        <summary className="rounded-inset text-body-strong text-fault">
          Permanently delete this workspace
        </summary>
        <div className="mt-3 space-y-3">
          <Field
            label="Type the workspace name to confirm"
            htmlFor="company-settings-delete-confirm"
            hint={`Exactly: ${company.name}. Its people, work and files are deleted for good.`}
          >
            <Input
              id="company-settings-delete-confirm"
              value={confirmName}
              onChange={(event) => setConfirmName(event.target.value)}
              autoComplete="off"
              data-company-settings-delete-confirm=""
            />
          </Field>
          <Button
            variant="destructive"
            size="xs"
            onClick={() => remove.mutate()}
            disabled={busy || confirmName !== company.name}
            data-company-settings-delete=""
          >
            {remove.isPending ? 'Deleting…' : 'Delete workspace'}
          </Button>
        </div>
      </details>
      <FormError error={archive.error ?? remove.error} />
    </section>
  );
}
