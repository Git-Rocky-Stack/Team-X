import { useQueryClient } from '@tanstack/react-query';
import type { Company, CompanyTemplateSummary } from '@team-x/shared-types';
import { type FormEvent, useState } from 'react';

import { WorkspaceIdentityFields, WorkspaceThemeField } from './workspace-fields.js';
import {
  NO_FIELD_ERRORS,
  type WorkspaceTheme,
  slugTakenError,
  suggestSlug,
  validateWorkspace,
} from './workspace-rules.js';

import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { RadioPads } from '@/components/ui/radio-pads.js';
import {
  useCompanyTemplatePreview,
  useCompanyTemplates,
  useImportCompanyPackage,
} from '@/hooks/use-company-portability.js';
import { useCreateCompany } from '@/hooks/use-create-company.js';
import { errorMessage } from '@/lib/errors.js';
import { plural } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

type CreateMode = 'blank' | 'template';

const MODES: readonly { value: CreateMode; label: string }[] = [
  { value: 'blank', label: 'Blank workspace' },
  { value: 'template', label: 'From a template' },
];

interface CreateCompanyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateCompanyDialog({ open, onOpenChange }: CreateCompanyDialogProps) {
  // Mounted per opening, so every workspace starts from an empty form.
  return open ? <CreateCompanyForm onOpenChange={onOpenChange} /> : null;
}

function CreateCompanyForm({ onOpenChange }: Pick<CreateCompanyDialogProps, 'onOpenChange'>) {
  const [mode, setMode] = useState<CreateMode>('blank');
  /** Null until typed: a suggestion fills the field until then. */
  const [typedName, setTypedName] = useState<string | null>(null);
  const [typedSlug, setTypedSlug] = useState<string | null>(null);
  const [templatePath, setTemplatePath] = useState('');
  const [theme, setTheme] = useState<WorkspaceTheme>('dark');
  const [fieldErrors, setFieldErrors] = useState(NO_FIELD_ERRORS);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const setCompanyId = useAppStore((s) => s.setCompanyId);
  const queryClient = useQueryClient();
  const createCompany = useCreateCompany();
  const importPackage = useImportCompanyPackage();
  const templatesQuery = useCompanyTemplates();
  const templates = templatesQuery.data ?? [];
  const template =
    mode === 'template'
      ? (templates.find((entry) => entry.packagePath === templatePath) ?? templates[0] ?? null)
      : null;
  const preview = useCompanyTemplatePreview(template?.packagePath ?? null);

  const suggestion = template ? preview.data : undefined;
  const name = typedName ?? suggestion?.suggestedCompanyName ?? '';
  const slug =
    typedSlug ?? (typedName === null && suggestion ? suggestion.suggestedSlug : suggestSlug(name));

  const pending = createCompany.isPending || importPackage.isPending;
  const canSubmit =
    name.trim().length > 0 && slug.length > 0 && (mode === 'blank' || template !== null);

  async function create(): Promise<Company> {
    const identity = { name: name.trim(), slug };
    if (!template) {
      const { companyId } = await createCompany.mutateAsync({ ...identity, theme });
      return {
        ...identity,
        id: companyId,
        status: 'running',
        icon: null,
        theme,
        createdAt: Date.now(),
        settings: { theme },
      };
    }
    const { companyId, manifest } = await importPackage.mutateAsync({
      ...identity,
      packagePath: template.packagePath,
    });
    return {
      ...identity,
      id: companyId,
      status: 'running',
      icon: template.company.icon ?? null,
      theme: template.company.theme,
      createdAt: Date.now(),
      workspaceOriginId: manifest.workspaceOriginId,
      companyOriginId: manifest.companyOriginId,
      settings: template.company.settings,
    };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || !canSubmit) return;
    const invalid = validateWorkspace(name, slug);
    setFieldErrors(invalid ?? NO_FIELD_ERRORS);
    setSubmitError(null);
    if (invalid) return;

    let company: Company;
    try {
      company = await create();
    } catch (error) {
      const message = errorMessage(error, 'The workspace was not created.');
      const taken = slugTakenError(message);
      if (taken) setFieldErrors({ name: null, slug: taken });
      else setSubmitError(message);
      return;
    }

    // The list has to hold the workspace before it becomes the open one.
    queryClient.setQueryData<Company[]>(['companies'], (current = []) =>
      current.some((entry) => entry.id === company.id) ? current : [...current, company],
    );
    setCompanyId(company.id);
    onOpenChange(false);
    queryClient.invalidateQueries({ queryKey: ['companies'] });
    queryClient.invalidateQueries({ queryKey: ['company-templates'] });
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        showClose={false}
        className="max-h-[88vh] max-w-xl grid-rows-[auto_minmax(0,1fr)]"
        data-create-company-dialog=""
      >
        <DialogHeader className="pr-0">
          <DialogTitle>Create workspace</DialogTitle>
          <DialogDescription>
            One company with its own people, work and files. It opens as soon as it exists.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="flex min-h-0 flex-col gap-4">
          <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto p-1">
            <div data-create-company-mode={mode}>
              <RadioPads
                label="Start with"
                options={MODES}
                value={mode}
                onChange={(next) => {
                  setMode(next);
                  setSubmitError(null);
                }}
              />
            </div>

            {mode === 'template' ? (
              <Field label="Template" htmlFor="create-company-template">
                <NativeSelect
                  id="create-company-template"
                  value={template?.packagePath ?? ''}
                  onChange={(event) => setTemplatePath(event.target.value)}
                  disabled={templates.length === 0}
                  data-create-company-template=""
                >
                  {templates.length === 0 ? <option value="">No templates</option> : null}
                  {templates.map((entry) => (
                    <option key={entry.packagePath} value={entry.packagePath}>
                      {entry.company.name}
                    </option>
                  ))}
                </NativeSelect>
                <TemplateNote
                  template={template}
                  loading={templatesQuery.isLoading}
                  error={templatesQuery.error ?? preview.error}
                  warnings={preview.data?.warnings ?? []}
                />
              </Field>
            ) : null}

            <div className="grid grid-cols-2 gap-4">
              <WorkspaceIdentityFields
                form="create-company"
                name={name}
                slug={slug}
                errors={fieldErrors}
                onNameChange={setTypedName}
                onSlugChange={setTypedSlug}
              />
            </div>

            {mode === 'blank' ? (
              <WorkspaceThemeField form="create-company" value={theme} onChange={setTheme} />
            ) : null}
          </div>

          <div data-create-company-error={submitError ? 'submit' : undefined}>
            <FormError error={submitError} />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" type="button" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              type="submit"
              disabled={!canSubmit || pending}
              data-create-company-submit=""
            >
              {pending ? 'Creating…' : 'Create workspace'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface TemplateNoteProps {
  template: CompanyTemplateSummary | null;
  loading: boolean;
  error: unknown;
  warnings: readonly string[];
}

/** What the chosen template brings with it, or why there is none to choose. */
function TemplateNote({ template, loading, error, warnings }: TemplateNoteProps) {
  if (error) return <FormError error={error} />;
  if (!template) {
    return (
      <p className="text-caption text-muted-foreground">
        {loading
          ? 'Loading templates.'
          : 'To make one, save a workspace as a template in Settings, Data.'}
      </p>
    );
  }
  return (
    <div className="space-y-1 text-caption text-muted-foreground">
      <p>
        Brings {plural(template.employeeCount, 'employee')},{' '}
        {plural(template.runtimeProfileCount, 'runtime')},{' '}
        {plural(template.routineCount, 'routine')} and{' '}
        {plural(template.extensionCount, 'extension')}, with its own finish and settings.
      </p>
      {warnings.map((warning) => (
        <p key={warning} className="text-hold">
          {warning}
        </p>
      ))}
    </div>
  );
}
