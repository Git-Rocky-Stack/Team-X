import { Fragment } from 'react';

import { AuthorityReviewsPlate } from './authority-reviews-plate.js';
import { AutonomyPlate } from './autonomy-plate.js';
import { McpServersPlate } from './mcp-servers-plate.js';
import { SkillsPlate } from './skills-plate.js';

import { Plate, SubviewState } from '@/components/console/index.js';
import { useAppStore } from '@/store/app-store.js';

export function ExtensionsSection() {
  const companyId = useAppStore((state) => state.companyId);
  return (
    <>
      {companyId ? (
        // A half-filled dialog belongs to this workspace, so it must not outlive it.
        <Fragment key={companyId}>
          <McpServersPlate companyId={companyId} />
          <SkillsPlate companyId={companyId} />
          <AuthorityReviewsPlate companyId={companyId} />
        </Fragment>
      ) : (
        <Plate title="Extensions">
          <SubviewState state="empty" title="Select a workspace to manage its extensions" />
        </Plate>
      )}
      <AutonomyPlate companyId={companyId} />
    </>
  );
}
