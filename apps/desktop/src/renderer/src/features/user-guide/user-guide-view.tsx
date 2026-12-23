import type { Company, Employee } from '@team-x/shared-types';
import { useState } from 'react';

import { GuideChecklist } from './guide-checklist.js';
import { guideTaskById } from './guide-progress.js';
import { GuideReading } from './guide-reading.js';
import { GuideTopicList } from './guide-topic-list.js';
import type { GuideTask } from './guide-types.js';
import { useUserGuide } from './use-user-guide.js';

import { Plate, SubviewState, ViewHeader, ViewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';

interface UserGuideViewProps {
  company: Company | null;
  employees: Employee[];
}

export function UserGuideView({ company, employees }: UserGuideViewProps) {
  const [search, setSearch] = useState('');
  const guide = useUserGuide({ company, employeeCount: employees.length });

  if (!company) {
    return (
      <div className="rack">
        <ViewHeader title="User Guide" />
        <ViewState
          state="empty"
          title="No workspace selected"
          description="The guide keeps track of your progress for each workspace. Create or choose one to begin."
        />
      </div>
    );
  }

  const topics = guide.visibleSections(search);
  const topic = topics.find((entry) => entry.id === guide.selectedSectionId) ?? topics[0] ?? null;
  const tasks = (topic?.taskIds ?? [])
    .map(guideTaskById)
    .filter((task): task is GuideTask => task !== undefined)
    .filter((task) => task.roles.includes(guide.preferences.selectedRole));
  const checklistPlaces = new Set(tasks.map((task) => task.actionId));

  return (
    <div className="rack xl:h-full">
      <ViewHeader
        title="User Guide"
        description={`How to run ${company.name}, one topic at a time.`}
        actions={
          guide.preferences.welcomeDismissedAt ? null : (
            <Button variant="outline" size="xs" onClick={guide.dismissWelcome}>
              Stop opening at start
            </Button>
          )
        }
      />
      {guide.saveError ? (
        <Plate>
          <FormError error={guide.saveError} />
        </Plate>
      ) : null}

      <div className="rack-row xl:min-h-0 xl:grid-cols-[20rem_minmax(0,1fr)] xl:grid-rows-[minmax(0,1fr)]">
        <GuideTopicList
          topics={topics}
          selectedId={topic?.id ?? null}
          onSelect={guide.setSelectedSection}
          role={guide.preferences.selectedRole}
          onRoleChange={guide.setSelectedRole}
          search={search}
          onSearchChange={setSearch}
          summary={guide.summary}
        />
        {topic ? (
          // Keyed so each topic opens at its first line.
          <div key={topic.id} className="rack xl:overflow-y-auto">
            <GuideReading
              topic={topic}
              // Places the checklist already leads to are not offered twice.
              actionIds={(topic.actionIds ?? []).filter((id) => !checklistPlaces.has(id))}
              onAction={guide.runAction}
            />
            {tasks.length > 0 ? (
              <GuideChecklist
                tasks={tasks}
                taskState={guide.taskState}
                onToggle={guide.toggleTask}
                onAction={guide.runAction}
              />
            ) : null}
          </div>
        ) : (
          <Plate>
            <SubviewState
              state="empty"
              title="No topic matches that search"
              action={
                <Button variant="outline" size="xs" onClick={() => setSearch('')}>
                  Clear search
                </Button>
              }
            />
          </Plate>
        )}
      </div>
    </div>
  );
}
