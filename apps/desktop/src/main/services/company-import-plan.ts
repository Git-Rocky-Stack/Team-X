/** What importing a company package will do, one line per section, for the preview. */
import {
  COMPANY_PACKAGE_IMPORT_PLAN_ACTIONS,
  type CompanyPackage,
  type CompanyPackageImportPlan,
  type CompanyPackageImportPlanAction,
  type CompanyPackageMissingSecretRef,
  type CompanyPackageSourceRef,
} from '@team-x/shared-types';

function planTotals(items: CompanyPackageImportPlan['items']) {
  const totals = Object.fromEntries(
    COMPANY_PACKAGE_IMPORT_PLAN_ACTIONS.map((action) => [action, 0]),
  ) as Record<CompanyPackageImportPlanAction, number>;
  for (const item of items) {
    totals[item.action] += 1;
  }
  return totals;
}

/** What becomes of the providers that the package chose and that are not set up here. */
function describeMissingProviders(
  { company, employees = [] }: CompanyPackage,
  exists: (providerId: string) => boolean,
): string | null {
  const isMissing = (providerId: string | undefined) => !!providerId && !exists(providerId);
  const lost = employees.filter(({ providerPref }) => isMissing(providerPref)).length;
  const { defaultProviderId } = company.settings;
  const defaultIsMissing = isMissing(defaultProviderId);
  const choose =
    'so choose one in Workspace settings. Until then Team-X takes Anthropic when it is set up, and otherwise Ollama.';
  if (lost === 0) {
    return defaultIsMissing
      ? `The Default provider of the package is not in Settings, Providers here, ${choose}`
      : null;
  }
  const people = `${formatCount(lost, 'employee')} had a provider that is not in Settings, Providers here, and will use the Default provider of this workspace.`;
  if (defaultIsMissing) return `${people} The one of the package is not there either, ${choose}`;
  return defaultProviderId ? people : `${people} The package names none, ${choose}`;
}

function formatCount(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? '' : 's'}`;
}

export function buildImportPlan(input: {
  packageData: CompanyPackage;
  source: CompanyPackageSourceRef;
  suggestedSlug: string;
  /** The package's own short name was taken here. */
  renamed: boolean;
  missingSecretRefs: CompanyPackageMissingSecretRef[];
  /** Whether a provider is set up under Settings, Providers here. */
  providerExists: (providerId: string) => boolean;
}): CompanyPackageImportPlan {
  const { packageData, source, suggestedSlug, renamed, missingSecretRefs, providerExists } = input;
  const items: CompanyPackageImportPlan['items'] = [];

  items.push({
    id: 'company',
    section: 'company',
    action: renamed ? 'rename' : 'create',
    label: 'Create the workspace',
    detail: renamed
      ? `The short name "${packageData.company.slug}" is taken, so this one becomes "${suggestedSlug}".`
      : `${packageData.company.name}, with the short name "${suggestedSlug}".`,
    count: 1,
  });

  const employees = packageData.employees?.length ?? 0;
  items.push({
    id: 'employees',
    section: 'employees',
    action: employees > 0 ? 'create' : 'skip',
    label: employees > 0 ? 'Create employees' : 'Skip employees',
    detail: employees > 0 ? `${formatCount(employees, 'employee')}.` : 'The package has none.',
    count: employees,
  });

  const missingProviders = describeMissingProviders(packageData, providerExists);
  if (missingProviders) {
    items.push({
      id: 'providers',
      section: 'employees',
      action: 'skip',
      label: 'Leave out providers that are not here',
      detail: missingProviders,
    });
  }

  const orgEdges = packageData.orgEdges?.length ?? 0;
  items.push({
    id: 'org',
    section: 'org',
    action: orgEdges > 0 ? 'create' : 'skip',
    label: orgEdges > 0 ? 'Create the org chart' : 'Skip the org chart',
    detail: orgEdges > 0 ? `${formatCount(orgEdges, 'reporting line')}.` : 'The package has none.',
    count: orgEdges,
  });

  const runtimeProfiles = packageData.autonomy?.runtimeProfiles?.length ?? 0;
  items.push({
    id: 'runtime-profiles',
    section: 'autonomy',
    action: runtimeProfiles > 0 ? 'create' : 'skip',
    label: runtimeProfiles > 0 ? 'Create runtimes' : 'Skip runtimes',
    detail:
      runtimeProfiles > 0
        ? `${formatCount(runtimeProfiles, 'runtime')}, switched off.`
        : 'The package has none.',
    count: runtimeProfiles,
  });

  const bound = (packageData.autonomy?.runtimeProfiles ?? []).flatMap(
    ({ kind, boundEmployeeIds }) => boundEmployeeIds.map(() => kind),
  );
  const runtimeBindings = bound.length;
  // Without a built-in runtime they keep their own provider. Nothing takes the place of the others.
  const waiting = bound.filter((kind) => kind !== 'teamx-internal').length;
  if (runtimeProfiles > 0) {
    items.push({
      id: 'runtime-bindings',
      section: 'runtime-bindings',
      action: runtimeBindings > 0 ? 'create' : 'skip',
      label: runtimeBindings > 0 ? 'Assign runtimes' : 'Skip runtime assignments',
      detail:
        runtimeBindings > 0
          ? `${formatCount(runtimeBindings, 'employee')} will use an imported runtime once it is on.${
              waiting > 0 ? ` ${waiting} of them cannot work before that.` : ''
            }`
          : 'No employee uses an imported runtime.',
      count: runtimeBindings,
    });
  }

  const routines = packageData.autonomy?.routines?.length ?? 0;
  items.push({
    id: 'routines',
    section: 'autonomy',
    action: routines > 0 ? 'create' : 'skip',
    label: routines > 0 ? 'Create routines' : 'Skip routines',
    detail:
      routines > 0
        ? `${formatCount(routines, 'routine')}, switched off and without past runs.`
        : 'The package has none.',
    count: routines,
  });

  const budgetPolicies = packageData.autonomy?.budgetPolicies?.length ?? 0;
  items.push({
    id: 'budget-policies',
    section: 'budget-policies',
    action: budgetPolicies > 0 ? 'create' : 'skip',
    label: budgetPolicies > 0 ? 'Create budgets' : 'Skip budgets',
    detail:
      budgetPolicies > 0 ? `${formatCount(budgetPolicies, 'budget')}.` : 'The package has none.',
    count: budgetPolicies,
  });

  const extensions = packageData.extensions?.extensions?.length ?? 0;
  const globalExtensions = (packageData.extensions?.extensions ?? []).filter(
    (extension) => extension.companyId === null,
  ).length;
  items.push({
    id: 'extensions',
    section: 'extensions',
    action: extensions - globalExtensions > 0 ? 'create' : 'skip',
    label: extensions - globalExtensions > 0 ? 'Create extensions' : 'Skip extensions',
    detail:
      extensions - globalExtensions > 0
        ? `${formatCount(extensions - globalExtensions, 'extension')}, switched off.${
            globalExtensions > 0
              ? ` ${globalExtensions} shared by every workspace will be left out.`
              : ''
          }`
        : 'The package has none for this workspace.',
    count: extensions - globalExtensions,
  });

  items.push({
    id: 'permissions',
    section: 'extensions',
    action: 'create',
    label: 'Start on the Safe level',
    detail:
      'Employees may read Documents, whatever the package allows. Change this in Settings, under Extensions, in Extension permissions.',
  });

  items.push({
    id: 'proactive',
    section: 'autonomy',
    action: 'create',
    label: 'Keep proactive mode off',
    detail: 'Employees start no work on their own. You can turn it on from the Dashboard.',
  });

  const goals = packageData.goals?.length ?? 0;
  const projects = packageData.projects?.length ?? 0;
  const tickets = packageData.tickets?.length ?? 0;
  const liveStateCount = goals + projects + tickets;
  items.push({
    id: 'work-state',
    section: 'projects',
    action: liveStateCount > 0 ? 'create' : 'skip',
    label:
      liveStateCount > 0
        ? 'Create goals, projects and tickets'
        : 'Skip goals, projects and tickets',
    detail:
      liveStateCount > 0
        ? `${formatCount(goals, 'goal')}, ${formatCount(projects, 'project')} and ${formatCount(tickets, 'ticket')}.`
        : 'The package has none.',
    count: liveStateCount,
  });

  const starterAssets = packageData.starterAssets?.length ?? 0;
  if (starterAssets > 0) {
    items.push({
      id: 'starter-assets',
      section: 'starter-assets',
      action: 'skip',
      label: 'Skip starter files',
      detail: `${formatCount(starterAssets, 'file')} listed. Team-X cannot create them yet.`,
      count: starterAssets,
    });
  }

  if (missingSecretRefs.length > 0) {
    const bindable = missingSecretRefs.filter((secret) => secret.bindable).length;
    const manual = missingSecretRefs.length - bindable;
    items.push({
      id: 'secret-bindings',
      section: 'secret-bindings',
      action: 'replace',
      label: 'Enter missing secrets',
      detail: [
        bindable > 0 && `${formatCount(bindable, 'secret')} can be entered here.`,
        manual > 0 && `${formatCount(manual, 'secret')} must be entered later, where it is used.`,
      ]
        .filter(Boolean)
        .join(' '),
      count: missingSecretRefs.length,
      blocking: false,
    });
  }

  if (packageData.manifest.mode === 'template') {
    items.push({
      id: 'template-library',
      section: 'template-library',
      action: 'create',
      label: 'Save as a template',
      detail: 'It joins your templates, ready for the next workspace.',
      count: 1,
    });
  }

  return {
    source,
    items,
    totals: planTotals(items),
    canImport: true,
    canInstallTemplate: packageData.manifest.mode === 'template',
  };
}
