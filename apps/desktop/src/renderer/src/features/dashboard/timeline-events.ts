import { type DashboardEvent, type Employee, wasWorkStopped } from '@team-x/shared-types';

import { describeEvent as describeRecordedEvent } from '../audit/event-catalog.js';

import type { LampTone } from '@/components/console/index.js';
import { actorLabel } from '@/lib/actor-label.js';
import { errorMessage } from '@/lib/errors.js';
import { formatDuration, plural } from '@/lib/format.js';
import { stopReason } from '@/lib/run-end-reason.js';

type EventPayload = Partial<{
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  employeeId: string;
  error: string;
  toEmployeeId: string;
  toolName: string;
  success: boolean;
}>;

export interface TimelineEntry {
  actor: string;
  action: string;
  /** Only events with an outcome carry one, so the lit rows stand out. */
  lamp: { label: string; tone: LampTone } | null;
}

/** One event in words: who, what they did, and how it turned out. */
export function describeEvent(
  event: DashboardEvent,
  employees: readonly Pick<Employee, 'id' | 'name'>[],
): TimelineEntry {
  const payload = event.payload as EventPayload;
  const nameOf = (id: string | undefined) => employees.find((employee) => employee.id === id)?.name;
  const actor = actorLabel(
    { id: event.actorId, kind: event.actorKind },
    employees,
    'Former employee',
  );

  switch (event.type) {
    case 'work.started':
      return {
        actor,
        action: payload.model ? `Started working with ${payload.model}` : 'Started working',
        lamp: { label: 'Running', tone: 'live' },
      };
    case 'work.completed': {
      const tokens = (payload.promptTokens ?? 0) + (payload.completionTokens ?? 0);
      const took = payload.latencyMs ? ` in ${formatDuration(payload.latencyMs)}` : '';
      return {
        actor,
        action: `Finished work${took}, ${plural(tokens, 'token')}`,
        lamp: { label: 'Done', tone: 'go' },
      };
    }
    case 'work.failed':
      if (wasWorkStopped(payload)) {
        return {
          actor: nameOf(payload.employeeId) ?? actor,
          action: stopReason(payload.error),
          lamp: { label: 'Stopped', tone: 'off' },
        };
      }
      return {
        // The orchestrator reports it; the payload says whose work it was.
        actor: nameOf(payload.employeeId) ?? actor,
        action: payload.error
          ? `Could not finish: ${errorMessage(payload.error)}`
          : 'Could not finish',
        lamp: { label: 'Failed', tone: 'fault' },
      };
    case 'work.queued':
      return { actor, action: 'Waiting for a turn', lamp: { label: 'Queued', tone: 'hold' } };
    case 'message.persisted':
      return { actor, action: 'Wrote a message', lamp: null };
    case 'message.agent_to_agent':
      return {
        actor,
        action: `Wrote to ${nameOf(payload.toEmployeeId) ?? 'a colleague'}`,
        lamp: null,
      };
    case 'tool.called':
      return { actor, action: `Used ${payload.toolName ?? 'a tool'}`, lamp: null };
    case 'tool.result':
      return {
        actor,
        action: `${payload.toolName ?? 'The tool'} ${payload.success ? 'answered' : 'failed'}`,
        lamp: payload.success ? null : { label: 'Failed', tone: 'fault' },
      };
    default: {
      const { label, detail } = describeRecordedEvent(
        event.type,
        event.payload as Record<string, unknown>,
        employees,
      );
      return { actor, action: detail ? `${label}: ${detail}` : label, lamp: null };
    }
  }
}
