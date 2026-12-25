import { type SubTab, SubTabs } from '@/components/console/index.js';
import { type DashboardSubview, useAppStore } from '@/store/app-store.js';

const SUBTABS: readonly SubTab<DashboardSubview>[] = [
  { value: 'cards', label: 'Mission Control' },
  { value: 'timeline', label: 'Timeline' },
  { value: 'stream', label: 'Stream' },
  { value: 'floor', label: 'Floor' },
  { value: 'commands', label: 'Commands' },
];

export function DashboardSubtabs() {
  const subview = useAppStore((s) => s.dashboardSubview);
  const setSubview = useAppStore((s) => s.setDashboardSubview);
  return <SubTabs label="Dashboard views" tabs={SUBTABS} value={subview} onChange={setSubview} />;
}
