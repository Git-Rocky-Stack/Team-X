import { type SubTab, SubTabs } from '@/components/console/index.js';
import { type ProjectsSubview, useAppStore } from '@/store/app-store.js';

const SUBTABS: readonly SubTab<ProjectsSubview>[] = [
  { value: 'kanban', label: 'Board' },
  { value: 'goals', label: 'Goals' },
  { value: 'schedule', label: 'Schedule' },
];

export function ProjectsSubtabs() {
  const subview = useAppStore((s) => s.projectsSubview);
  const setSubview = useAppStore((s) => s.setProjectsSubview);
  return <SubTabs label="Project views" tabs={SUBTABS} value={subview} onChange={setSubview} />;
}
