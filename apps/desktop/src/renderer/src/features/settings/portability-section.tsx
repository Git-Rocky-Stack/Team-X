import { ExportPlate } from './export-plate.js';
import { ImportPackagePlate } from './import-package-plate.js';
import { SharingPlate } from './sharing-plate.js';
import { TemplatesPlate } from './templates-plate.js';

import { useCompanies } from '@/hooks/use-companies.js';
import { useAppStore } from '@/store/app-store.js';

/** Moving whole workspaces in and out of this machine, and who they are shared with. */
export function PortabilitySection() {
  const companyId = useAppStore((state) => state.companyId);
  const { data: companies = [] } = useCompanies();
  const company = companies.find((entry) => entry.id === companyId) ?? null;
  return (
    <>
      {/* Not keyed: importing opens the new workspace, and says here that it did. */}
      <ImportPackagePlate companyId={companyId} />
      <ExportPlate key={`export:${companyId}`} company={company} />
      <TemplatesPlate />
      {company ? <SharingPlate key={`sharing:${companyId}`} company={company} /> : null}
    </>
  );
}
