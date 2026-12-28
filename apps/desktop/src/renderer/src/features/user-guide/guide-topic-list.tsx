import type { UserGuideRole } from '@team-x/shared-types';

import { guideRoleDescription, guideRoleLabel } from './guide-progress.js';
import type { guideCompletionSummary } from './guide-summary.js';
import type { GuideSection } from './guide-types.js';

import { Glass, Meter, Plate, Segmented } from '@/components/console/index.js';
import { Input } from '@/components/ui/input.js';
import { cn } from '@/lib/utils.js';

const ROLES = (['owner', 'operator', 'builder'] as const).map((value) => ({
  value,
  label: guideRoleLabel(value),
}));

interface GuideTopicListProps {
  topics: readonly GuideSection[];
  selectedId: string | null;
  onSelect: (topicId: string) => void;
  role: UserGuideRole;
  onRoleChange: (role: UserGuideRole) => void;
  search: string;
  onSearchChange: (search: string) => void;
  summary: ReturnType<typeof guideCompletionSummary>;
}

/** What to read: the topics for one role, and how far its checklist has come. */
export function GuideTopicList({
  topics,
  selectedId,
  onSelect,
  role,
  onRoleChange,
  search,
  onSearchChange,
  summary,
}: GuideTopicListProps) {
  return (
    <Plate bodyClassName="flex min-h-0 flex-col gap-3">
      <div className="space-y-2" data-user-guide-role={role}>
        <Segmented
          label="Your role"
          options={ROLES}
          value={role}
          onChange={onRoleChange}
          className="grid grid-cols-3 [&>button]:px-1"
        />
        <p className="text-caption text-muted-foreground">{guideRoleDescription(role)}</p>
      </div>
      <Input
        type="search"
        value={search}
        onChange={(event) => onSearchChange(event.target.value)}
        placeholder="Search the guide"
        aria-label="Search the user guide"
        data-user-guide-search=""
      />
      <Glass className="max-h-72 flex-1 overflow-y-auto pb-2 xl:max-h-none">
        <nav aria-label="Guide topics">
          {topics.length === 0 ? (
            <p className="px-4 py-3 text-body-sm text-muted-foreground">Nothing found.</p>
          ) : null}
          {topics.map((topic, index) => (
            <div key={topic.id}>
              {topic.category === topics[index - 1]?.category ? null : (
                <p className="px-4 pb-1 pt-3 text-silk text-muted-foreground">{topic.category}</p>
              )}
              <button
                type="button"
                onClick={() => onSelect(topic.id)}
                aria-current={topic.id === selectedId ? 'true' : undefined}
                className={cn(
                  'display-row text-body-sm',
                  topic.id === selectedId && 'display-row-active glow',
                )}
                data-user-guide-section-nav={topic.id}
              >
                {topic.title}
              </button>
            </div>
          ))}
        </nav>
      </Glass>
      <div className="space-y-2">
        <div className="flex items-center justify-between text-silk text-muted-foreground">
          <span>
            {summary.coreRemaining > 0 ? `Setup, ${summary.coreRemaining} left` : 'Setup done'}
          </span>
          <span>
            {summary.completed} of {summary.total}
          </span>
        </div>
        <Meter
          variant="progress"
          label="Checklist progress"
          segments={16}
          value={summary.total > 0 ? summary.completed / summary.total : 0}
        />
      </div>
    </Plate>
  );
}
