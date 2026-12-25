import { type FormEvent, useCallback, useState } from 'react';

import { ImportPackageForm } from './import-package-form.js';
import { PackagePreview } from './package-preview.js';
import { Loaded } from './settings-plate.js';

import { Plate } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Field } from '@/components/ui/field.js';
import { Input } from '@/components/ui/input.js';
import { useCompanyPackagePreview } from '@/hooks/use-company-portability.js';
import { useStagedPortabilityImport } from '@/hooks/use-staged-portability-import.js';

/**
 * Reads a package, shows what it would do, then imports it. Reading waits for
 * the button: the reference may be on GitHub, and is fetched whole.
 */
export function ImportPackagePlate({ companyId }: { companyId: string | null }) {
  const [text, setText] = useState('');
  const [packageRef, setPackageRef] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  const previewQuery = useCompanyPackagePreview(packageRef);

  const review = useCallback((nextRef: string) => {
    setText(nextRef);
    setPackageRef(nextRef);
    setOutcome(null);
  }, []);
  useStagedPortabilityImport(review);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const nextRef = text.trim();
    if (!nextRef) return;
    if (nextRef === packageRef) void previewQuery.refetch();
    else review(nextRef);
  }

  function handleDone(message: string) {
    setText('');
    setPackageRef(null);
    setOutcome(message);
  }

  return (
    <Plate title="Import" bodyClassName="space-y-4">
      <form onSubmit={handleSubmit}>
        <Field
          label="Workspace or template package"
          htmlFor="portability-package"
          hint="A .teamx-package.json file, its GitHub address, or owner/repo@branch:path. Nothing changes until you import it."
        >
          <div className="flex items-center gap-2">
            <Input
              id="portability-package"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="C:\Packages\ops.teamx-package.json"
              spellCheck={false}
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={!text.trim() || previewQuery.isFetching}
            >
              {previewQuery.isFetching ? 'Reading…' : 'Review'}
            </Button>
          </div>
        </Field>
      </form>
      {outcome ? <output className="block text-body-sm text-go">{outcome}</output> : null}
      {packageRef ? (
        <Loaded query={previewQuery} what="the package">
          {(preview) => (
            <>
              <PackagePreview preview={preview} />
              <ImportPackageForm
                key={packageRef}
                packageRef={packageRef}
                preview={preview}
                companyId={companyId}
                onDone={handleDone}
              />
            </>
          )}
        </Loaded>
      ) : null}
    </Plate>
  );
}
