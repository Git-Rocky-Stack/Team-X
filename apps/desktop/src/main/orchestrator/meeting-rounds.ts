/**
 * Lets the attendees of a meeting speak: the chair, then everybody else once.
 * A round runs when a meeting is called and after each interjection, never on
 * its own, so what a meeting costs follows from what the person does.
 */

import { type MeetingTurnPayload, STOPPED_BY_PERSON_ERROR } from '@team-x/shared-types';

import { parseStringArray } from '../db/json-columns.js';
import type { MeetingRow } from '../db/repos/meetings.js';
import type { AppendMessageInput, MessageRow } from '../db/repos/messages.js';
import { findStaff } from '../services/staff.js';

import type { Orchestrator, OrchestratorEmployeesRepo } from './contracts.js';
import type { EventBus } from './event-bus.js';
import { buildTranscript, clipTranscript } from './meeting-transcript.js';
import { AppClosingError } from './turn-abort.js';
import { isWorkFailureReported } from './work-failure-reports.js';

export interface MeetingRoundsDeps {
  orchestrator: Pick<Orchestrator, 'runMeetingTurn' | 'stopThread'>;
  bus: Pick<EventBus, 'emit'>;
  meetingsRepo: { getById(id: string): MeetingRow | null };
  messagesRepo: {
    append(input: AppendMessageInput): string;
    listByThread(threadId: string): MessageRow[];
  };
  employeesRepo: OrchestratorEmployeesRepo;
  logger: { warn: (msg: string, err?: unknown) => void };
}

export interface MeetingRounds {
  /** Starts a round after the ones already asked for, and returns at once. */
  start(meetingId: string, trigger: RoundTrigger): void;
  /** Ends the running round and waits until its speaker has stopped. */
  stop(meetingId: string): Promise<void>;
  /** Resolves when every round asked for so far is over. */
  settled(meetingId: string): Promise<void>;
}

export interface RoundTrigger {
  kind: 'opening' | 'interjection';
  /** The agenda or the interjection. */
  messageId: string;
}

interface Attendee {
  id: string;
  name: string;
  title: string;
}

interface Rounds {
  stopped: boolean;
  last: Promise<void>;
}

export function createMeetingRounds(deps: MeetingRoundsDeps): MeetingRounds {
  const { orchestrator, bus, meetingsRepo, messagesRepo, employeesRepo, logger } = deps;
  const roundsByMeeting = new Map<string, Rounds>();

  /** The chair first. Somebody who left during the meeting no longer speaks. */
  function listSpeakers(meeting: MeetingRow): Attendee[] {
    const ids = new Set([meeting.chairId, ...parseStringArray(meeting.attendeesJson)]);
    return [...ids]
      .map((id) => findStaff(employeesRepo, id))
      .filter((employee) => employee !== null);
  }

  /** Whether the round goes on to the next speaker. */
  async function letSpeak(
    meeting: MeetingRow,
    speaker: Attendee,
    speakers: readonly Attendee[],
    trigger: RoundTrigger,
    rounds: Rounds,
  ): Promise<boolean> {
    const { id: meetingId, companyId, threadId } = meeting;
    const { messageId } = trigger;
    const transcript = buildTranscript(messagesRepo.listByThread(threadId), {
      employees: employeesRepo,
      human: 'The person you work for',
    });
    bus.emit<MeetingTurnPayload>({
      type: 'meeting.turn',
      companyId,
      actorId: speaker.id,
      actorKind: 'employee',
      payload: { meetingId, threadId, employeeId: speaker.id, messageId },
    });
    try {
      await orchestrator.runMeetingTurn({
        threadId,
        employeeId: speaker.id,
        messageId,
        prompt: describeTurn({ meeting, speaker, speakers, transcript, kind: trigger.kind }),
      });
      return true;
    } catch (err) {
      // The database closes next, so the rounds after this one must not start either.
      if (err instanceof AppClosingError) rounds.stopped = true;
      if (rounds.stopped) return false;
      const wasStopped = isStoppedByPerson(err);
      // A run that failed says so in its own reply, and the others can still speak.
      // So they can when somebody has left just before their turn.
      const hasLeft = findStaff(employeesRepo, speaker.id) === null;
      if (!wasStopped && (hasLeft || !isWorkFailureReported(err))) return true;

      const reason = err instanceof Error ? err.message : String(err);
      say(
        meeting,
        wasStopped
          ? 'You stopped this round. Interject to start another one.'
          : `This round stopped before ${speaker.name} could speak. ${reason}`,
      );
      return false;
    }
  }

  function say({ companyId, threadId }: MeetingRow, content: string): void {
    const messageId = messagesRepo.append({
      threadId,
      authorId: 'system',
      authorKind: 'system',
      content,
    });
    bus.emit({
      type: 'message.persisted',
      companyId,
      actorId: 'orchestrator',
      actorKind: 'orchestrator',
      payload: { threadId, messageId },
    });
  }

  async function runRound(meetingId: string, trigger: RoundTrigger, rounds: Rounds): Promise<void> {
    const meeting = rounds.stopped ? null : meetingsRepo.getById(meetingId);
    if (!meeting) return;
    const speakers = listSpeakers(meeting);
    for (const speaker of speakers) {
      if (rounds.stopped) return;
      if (!(await letSpeak(meeting, speaker, speakers, trigger, rounds))) return;
    }
  }

  return {
    start(meetingId, trigger) {
      const rounds = roundsByMeeting.get(meetingId) ?? { stopped: false, last: Promise.resolve() };
      roundsByMeeting.set(meetingId, rounds);
      rounds.last = rounds.last
        .then(() => runRound(meetingId, trigger, rounds))
        .catch((err: unknown) => logger.warn(`a round of meeting ${meetingId} failed`, err));
    },

    async stop(meetingId) {
      const rounds = roundsByMeeting.get(meetingId);
      const meeting = meetingsRepo.getById(meetingId);
      if (!rounds || !meeting) return;
      rounds.stopped = true;
      orchestrator.stopThread(meeting.threadId);
      await rounds.last;
      roundsByMeeting.delete(meetingId);
    },

    async settled(meetingId) {
      await roundsByMeeting.get(meetingId)?.last;
    },
  };
}

/** A running turn ends with the abort itself, a queued one with this message. */
function isStoppedByPerson(err: unknown): boolean {
  return (
    err instanceof Error && (err.name === 'AbortError' || err.message === STOPPED_BY_PERSON_ERROR)
  );
}

function describeTurn(turn: {
  meeting: MeetingRow;
  speaker: Attendee;
  speakers: readonly Attendee[];
  transcript: string;
  kind: RoundTrigger['kind'];
}): string {
  const { meeting, speaker, speakers, transcript, kind } = turn;
  const isChair = speaker.id === meeting.chairId;
  const present = speakers.map(({ id, name, title }) =>
    id === meeting.chairId ? `${name} (${title}, chair)` : `${name} (${title})`,
  );
  return [
    `You are ${speaker.name}, in a meeting with the person you work for. Present: ${present.join(', ')}.`,
    `Agenda: ${meeting.agenda || 'none was given'}`,
    transcript.length > 0 ? `What was said so far:\n\n${clipTranscript(transcript)}` : '',
    kind === 'opening' && isChair
      ? 'You chair this meeting. Open it: say what has to be settled, and give your own view first.'
      : kind === 'opening'
        ? 'It is your turn. Give your view on the agenda from your role, and respond to what the others said.'
        : 'It is your turn. Respond to the latest words of the person you work for, from your role.',
    'Speak once and keep it short. Add what is new instead of repeating others. Do not write your name in front, and do not speak for anybody else. You have no tools during the meeting.',
  ]
    .filter(Boolean)
    .join('\n\n');
}
