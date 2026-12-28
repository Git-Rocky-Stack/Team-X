import type { CompanyImportPreview } from '@team-x/shared-types';
import { type FormEvent, useState } from 'react';

import { missingSecrets, secretBindings } from './package-secrets.js';

import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { Input } from '@/components/ui/input.js';
import {
  useImportCompanyPackage,
  useInstallCompanyTemplate,
} from '@/hooks/use-company-portability.js';
import { useAppStore } from '@/store/app-store.js';

interface ImportPackageFormProps {
  packageRef: string;
  preview: CompanyImportPreview;
  companyId: string | null;
  /** Called with one sentence saying what was created. */
  onDone: (message: string) => void;
}

/** The last step: name the new workspace, enter the keys it was exported without, import. */
export function ImportPackageForm({
  packageRef,
  preview,
  companyId,
  onDone,
}: ImportPackageFormProps) {
  const setCompanyId = useAppStore((state) => state.setCompanyId);
  const importPackage = useImportCompanyPackage();
  const installTemplate = useInstallCompanyTemplate(companyId);
  const [name, setName] = useState(preview.suggestedCompanyName);
  const [slug, setSlug] = useState(preview.suggestedSlug);
  const [secrets, setSecrets] = useState<Record<string, string>>({});

  const refs = missingSecrets(preview);
  const manualRefs = refs.filter((ref) => !ref.bindable);
  const isTemplate = preview.manifest.mode === 'template';
  const pending = importPackage.isPending || installTemplate.isPending;
  const allowed = isTemplate ? preview.plan?.canInstallTemplate : preview.plan?.canImport;
  const ready = isTemplate || (name.trim().length > 0 && slug.trim().length > 0);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const bindings = secretBindings(refs, secrets);
    if (isTemplate) {
      installTemplate.mutate(
        { packageRef, secretBindings: bindings },
        { onSuccess: ({ template }) => onDone(`${template.company.name} is now a template.`) },
      );
      return;
    }
    importPackage.mutate(
      { packageRef, name: name.trim(), slug: slug.trim(), secretBindings: bindings },
      {
        onSuccess: (result) => {
          onDone(`${name.trim()} was imported, and is now open.`);
          setCompanyId(result.companyId);
        },
      },
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {isTemplate ? null : (
        <div className="grid grid-cols-2 gap-4">
          <Field label="Workspace name" htmlFor="portability-name">
            <Input
              id="portability-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field
            label="Short name"
            htmlFor="portability-slug"
            hint="Lowercase words joined by hyphens."
          >
            <Input
              id="portability-slug"
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
              spellCheck={false}
            />
          </Field>
        </div>
      )}
      {refs
        .filter((ref) => ref.bindable)
        .map((ref) => (
          <Field
            key={ref.id}
            label={ref.label}
            htmlFor={`portability-secret-${ref.id}`}
            hint="Optional now. Kept in your system keychain."
          >
            <Input
              id={`portability-secret-${ref.id}`}
              type="password"
              autoComplete="off"
              value={secrets[ref.id] ?? ''}
              onChange={(event) =>
                setSecrets((current) => ({ ...current, [ref.id]: event.target.value }))
              }
              placeholder="Paste a key"
              data-portability-secret-input={ref.id}
            />
          </Field>
        ))}
      {manualRefs.length > 0 ? (
        <p className="max-w-[72ch] text-body-sm text-muted-foreground">
          Enter these again after the import, where they are used:{' '}
          {manualRefs.map((ref) => ref.label).join(', ')}.
        </p>
      ) : null}
      <FormError error={importPackage.error ?? installTemplate.error} />
      <div className="flex justify-end">
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={!ready || allowed === false || pending}
        >
          {pending ? 'Importing…' : isTemplate ? 'Add template' : 'Import workspace'}
        </Button>
      </div>
    </form>
  );
}
