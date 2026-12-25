import type { RoleSummary } from '@team-x/shared-types';

/** At least one role on every level. The real pack is checked in the main process. */
export const TEST_ROLES: RoleSummary[] = [
  { id: 'data-engineer', name: 'Data Engineer', level: 'ic' },
  { id: 'senior-fullstack-engineer', name: 'Senior Fullstack Engineer', level: 'ic' },
  { id: 'design-lead', name: 'Design Lead', level: 'lead' },
  { id: 'data-engineering-manager', name: 'Data Engineering Manager', level: 'management' },
  { id: 'chief-executive-officer', name: 'Chief Executive Officer', level: 'officer' },
  { id: 'chief-technology-officer', name: 'Chief Technology Officer', level: 'officer' },
  { id: 'vp-engineering', name: 'VP of Engineering', level: 'senior-management' },
  { id: 'tech-lead', name: 'Tech Lead', level: 'supervisor' },
];
