import { DiscoverPanel } from './discover-panel.js';
import { EndpointsPanel } from './endpoints-panel.js';
import { LibraryPanel } from './library-panel.js';
import { RuntimePanel } from './runtime-panel.js';

import { type SubTab, SubTabs } from '@/components/console/index.js';
import { type ModelsPanel, useAppStore } from '@/store/app-store.js';

const TABS: readonly SubTab<ModelsPanel>[] = [
  { value: 'library', label: 'Library' },
  { value: 'discover', label: 'Discover' },
  { value: 'endpoints', label: 'Endpoints' },
  { value: 'runtime', label: 'Runtime' },
];

/** The open tab lives in the app store, so it survives a trip to another view. */
export function ModelsView() {
  const panel = useAppStore((s) => s.modelsPanel);
  const setPanel = useAppStore((s) => s.setModelsPanel);

  return (
    <div className="rack">
      <SubTabs label="Model subsystem" tabs={TABS} value={panel} onChange={setPanel} />
      {panel === 'library' ? <LibraryPanel /> : null}
      {panel === 'discover' ? <DiscoverPanel /> : null}
      {panel === 'endpoints' ? <EndpointsPanel /> : null}
      {panel === 'runtime' ? <RuntimePanel /> : null}
    </div>
  );
}
