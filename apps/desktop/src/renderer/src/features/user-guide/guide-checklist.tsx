import { guideActionById } from './guide-progress.js';
import type { GuideTask } from './guide-types.js';
import type { GuideTaskState } from './use-user-guide.js';

import { Lamp, type LampTone, Plate } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';

const STATE: Record<GuideTaskState, { label: string; tone: LampTone }> = {
  done: { label: 'Done', tone: 'go' },
  open: { label: 'To do', tone: 'off' },
  checking: { label: 'Checking', tone: 'live' },
};

interface GuideChecklistProps {
  tasks: readonly GuideTask[];
  taskState: (task: GuideTask) => GuideTaskState;
  onToggle: (taskId: string, done: boolean) => void;
  onAction: (actionId: string) => void;
}

/** What to do about the topic. Opening a place counts as having looked at it. */
export function GuideChecklist({ tasks, taskState, onToggle, onAction }: GuideChecklistProps) {
  const done = tasks.filter((task) => taskState(task) === 'done').length;

  function open(task: GuideTask, actionId: string) {
    if (task.kind !== 'auto') onToggle(task.id, true);
    onAction(actionId);
  }

  return (
    <Plate title="Checklist" note={`${done} of ${tasks.length}`}>
      <ul className="divide-y divide-hairline border-y border-hairline">
        {tasks.map((task) => {
          const state = taskState(task);
          const { actionId } = task;
          return (
            <li
              key={task.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
              data-user-guide-task={task.id}
            >
              <Lamp className="w-24 shrink-0" {...STATE[state]} />
              <div className="min-w-48 flex-1">
                <p className="text-body-strong">{task.title}</p>
                <p className="text-body-sm text-muted-foreground">{task.description}</p>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                {task.kind === 'auto' ? null : (
                  <Button
                    variant={actionId ? 'ghost' : 'outline'}
                    size="xs"
                    aria-label={`${state === 'done' ? 'Mark as to do' : 'Mark as done'}: ${task.title}`}
                    onClick={() => onToggle(task.id, state !== 'done')}
                  >
                    {state === 'done' ? 'Mark to do' : 'Mark done'}
                  </Button>
                )}
                {actionId ? (
                  <Button variant="outline" size="xs" onClick={() => open(task, actionId)}>
                    {guideActionById(actionId)?.label}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </Plate>
  );
}
