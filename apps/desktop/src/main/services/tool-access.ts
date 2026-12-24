import type { PrivacyTier } from '@team-x/shared-types';

import type { AuthorityResolverService } from './authority-resolver-service.js';
import type { ResolveToolAccess } from './tool-permissions.js';

/** Looks up what one employee's tools may do, the way it stands at the start of a turn. */
export function createToolAccessResolver(deps: {
  authorityResolver: Pick<AuthorityResolverService, 'resolveEmployee' | 'isPathAllowed'>;
  getMaxPrivacyTier: () => PrivacyTier;
}): ResolveToolAccess {
  return ({ employee, company }) => {
    const { toolsAllowed, toolsDenied } = deps.authorityResolver.resolveEmployee(
      company.id,
      employee.id,
    );
    return {
      allowed: toolsAllowed,
      denied: toolsDenied,
      isPathAllowed: (path) => deps.authorityResolver.isPathAllowed(company.id, employee.id, path),
      isLocalOnly: () => deps.getMaxPrivacyTier() === 'local',
    };
  };
}
