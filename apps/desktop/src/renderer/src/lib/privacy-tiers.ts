import type { PrivacyTier } from '@team-x/shared-types';

/** The tiers under the names that Settings, the status strip and refusals share. */
export const PRIVACY_TIER_LABEL: Record<PrivacyTier, string> = {
  local: 'Local Only',
  'open-source-cloud': 'Open-Source Cloud',
  'proprietary-cloud': 'All Providers',
};
