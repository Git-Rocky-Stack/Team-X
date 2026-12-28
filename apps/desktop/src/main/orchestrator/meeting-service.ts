/**
 * Meeting service: calling a meeting, speaking in it and ending it.
 *
 *   1. callMeeting: pause the company, open the meeting with its conversation
 *      and agenda, and let everybody speak once (see `meeting-rounds.ts`).
 *   2. interject: the operator says something, and everybody speaks once more.
 *   3. endMeeting: ask the chair's model for a summary and action items (see
 *      `meeting-minutes.ts`), create tickets for the items, resume the company.
 *      Without a usable model the minutes are the transcript.
 *
 * Everything a meeting needs is in its row and its thread, so it goes on after a
 * restart. While it runs, its pause keeps every other turn of the company queued.
 */

import type { MeetingActionItem, MeetingMode, TicketCreatedPayload } from '@team-x/shared-types';

import { parseStringArray } from '../db/json-columns.js';
import type { CreateMeetingInput, MeetingRow } from '../db/repos/meetings.js';
import type { AppendMessageInput, MessageRow } from '../db/repos/messages.js';
import type { CreateTicketInput } from '../db/repos/tickets.js';
import { LOCAL_OWNER_OPERATOR_ID } from '../services/operator-access-service.js';
import { isRefusal } from '../services/privacy-guard.js';
import { findStaff, isStaff } from '../services/staff.js';

import type { Orchestrator, OrchestratorEmployeesRepo } from './contracts.js';
import type { EventBus } from './event-bus.js';
import { type MeetingMinutesModelDeps, generateMeetingMinutes } from './meeting-minutes.js';
import { createMeetingRounds } from './meeting-rounds.js';
import { buildTranscript } from './meeting-transcript.js';

// ---------------------------------------------------------------------------
// Repo shapes — narrowed interfaces the service actually uses
// ---------------------------------------------------------------------------

export interface MeetingServiceMeetingsRepo {
  create(input: CreateMeetingInput): string;
  getById(id: string): MeetingRow | null;
  listByCompany(companyId: string): MeetingRow[];
  getActive(companyId: string): MeetingRow | null;
  end(id: string, opts?: { minutesMd?: string; actionItemsJson?: string }): void;
  setMinutes(id: string, minutesMd: string): void;
  setActionItems(id: string, actionItemsJson: string): void;
}

export interface MeetingServiceTicketsRepo {
  create(input: CreateTicketInput): string;
}

export interface MeetingServiceThreadsRepo {
  create(input: { companyId: string; kind: string; subject?: string; createdBy: string }): string;
  addMember(input: {
    threadId: string;
    memberId: string;
    memberKind: string;
    roleInThread?: string;
  }): void;
}

export interface MeetingServiceMessagesRepo {
  append(input: AppendMessageInput): string;
  listByThread(threadId: string): MessageRow[];
}

/**
 * Meetings whose end is in progress. `endMeeting` awaits the chair's minutes
 * call (up to 60 s) before the row is marked ended; the claim stops a second
 * end, or an interjection, from slipping into that window.
 */
const endingMeetings = new Set<string>();

/** Companies where a meeting is being called and still waits for running turns. */
const callingCompanies = new Set<string>();

// ---------------------------------------------------------------------------
// Service options
// ---------------------------------------------------------------------------

export interface MeetingServiceOptions {
  orchestrator: Orchestrator;
  bus: EventBus;
  meetingsRepo: MeetingServiceMeetingsRepo;
  threadsRepo: MeetingServiceThreadsRepo;
  messagesRepo: MeetingServiceMessagesRepo;
  employeesRepo: OrchestratorEmployeesRepo;
  ticketsRepo: MeetingServiceTicketsRepo;
  /**
   * Actor id of the human operator (interjections, thread membership, filed
   * tickets). Defaults to the local owner id the rest of the app uses.
   */
  humanUserId?: string;
  /**
   * Model access for end-of-meeting minutes (chair summary + action-item
   * extraction). Omitted → minutes are the plain transcript and no
   * action-item tickets are created.
   */
  minutes?: MeetingMinutesModelDeps;
  logger?: { warn: (msg: string, err?: unknown) => void };
}

export interface CallMeetingArgs {
  companyId: string;
  chairId: string;
  attendeeIds: string[];
  agenda: string;
  mode?: MeetingMode;
}

export interface CallMeetingResult {
  meetingId: string;
  threadId: string;
}

export interface EndMeetingResult {
  minutesMd: string | null;
  actionItems: MeetingActionItem[];
  ticketIds: string[];
}

export interface InterjectResult {
  messageId: string;
}

const NO_SUMMARY = { summary: null, actionItems: null };

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export function createMeetingService(opts: MeetingServiceOptions) {
  const {
    orchestrator,
    bus,
    meetingsRepo,
    threadsRepo,
    messagesRepo,
    employeesRepo,
    ticketsRepo,
    humanUserId = LOCAL_OWNER_OPERATOR_ID,
    minutes,
    logger = {
      warn: (msg: string, err?: unknown) => console.warn('[meeting-service]', msg, err),
    },
  } = opts;

  const rounds = createMeetingRounds({
    orchestrator,
    bus,
    meetingsRepo,
    messagesRepo,
    employeesRepo,
    logger,
  });

  /**
   * Run the chair-model minutes call. Any failure gets one log line, and
   * `endMeeting` falls back to the transcript-only minutes. They say why there is
   * no summary when Team-X did not send the transcript to the model of the chair.
   */
  async function generateMinutes(
    meeting: MeetingRow,
    attendeeIds: string[],
    transcript: string,
  ): Promise<{ summary: string | null; actionItems: MeetingActionItem[] | null }> {
    if (!minutes) return NO_SUMMARY;
    try {
      const everyone = [...new Set([meeting.chairId, ...attendeeIds])]
        .map((id) => employeesRepo.getById(id))
        .filter((e): e is NonNullable<typeof e> => e !== null);
      // The chair comes first. Should they have left, somebody else who was there writes them.
      const chair = everyone.find(isStaff);
      if (!chair) throw new Error('nobody who attended still works here');
      const attendees = everyone.map((e) => ({
        id: e.id,
        name: e.name,
        title: e.title,
        hasLeft: !isStaff(e),
      }));
      return await generateMeetingMinutes(minutes, {
        companyId: meeting.companyId,
        threadId: meeting.threadId,
        chair,
        agenda: meeting.agenda,
        attendees,
        transcript,
      });
    } catch (err) {
      logger.warn(
        `minutes for meeting ${meeting.id} fell back to the transcript — chair model unavailable or reply invalid`,
        err,
      );
      return isRefusal(err)
        ? { ...NO_SUMMARY, summary: `There is none. ${err.message}` }
        : NO_SUMMARY;
    }
  }

  /** Markdown checklist line per action item, naming the assignee when known. */
  function formatActionItems(items: readonly MeetingActionItem[]): string {
    if (items.length === 0) return 'None recorded.';
    return items
      .map((item) => {
        const owner = item.assigneeId ? employeesRepo.getById(item.assigneeId)?.name : undefined;
        const meta = [owner, item.priority].filter(Boolean).join(', ');
        return `- [ ] ${item.title}${meta ? ` (${meta})` : ''}`;
      })
      .join('\n');
  }

  function emitTicketCreated(
    meeting: MeetingRow,
    ticketId: string,
    { title, assigneeId }: { title: string; assigneeId: string | null },
  ): void {
    bus.emit<TicketCreatedPayload>({
      type: 'ticket.created',
      companyId: meeting.companyId,
      actorId: humanUserId,
      actorKind: 'user',
      payload: {
        ticketId,
        companyId: meeting.companyId,
        title,
        assigneeId,
        createdAt: Date.now(),
      },
    });
  }

  /** The chair first, then everybody else who was asked. Only people who work here can come. */
  function invitedStaff({ companyId, chairId, attendeeIds }: CallMeetingArgs): string[] {
    const ids = [...new Set([chairId, ...attendeeIds])];
    for (const id of ids) {
      const employee = findStaff(employeesRepo, id);
      if (!employee || employee.isSystem || employee.companyId !== companyId) {
        throw new Error('Somebody you invited no longer works here. Choose the attendees again.');
      }
    }
    return ids;
  }

  function openMeeting(args: CallMeetingArgs, attendees: string[]): CallMeetingResult {
    const { companyId, chairId, agenda, mode = 'round-robin' } = args;
    const threadId = threadsRepo.create({
      companyId,
      kind: 'meeting',
      subject: agenda || 'Meeting',
      createdBy: humanUserId,
    });
    threadsRepo.addMember({ threadId, memberId: humanUserId, memberKind: 'user' });
    for (const memberId of attendees) {
      const roleInThread = memberId === chairId ? 'chair' : 'attendee';
      threadsRepo.addMember({ threadId, memberId, memberKind: 'employee', roleInThread });
    }

    const meetingId = meetingsRepo.create({
      companyId,
      threadId,
      chairId,
      agenda,
      mode,
      attendeesJson: JSON.stringify(attendees),
    });
    const messageId = messagesRepo.append({
      threadId,
      authorId: 'system',
      authorKind: 'system',
      content: `**Meeting Agenda**\n\n${agenda || 'None given.'}`,
    });

    bus.emit({
      type: 'meeting.started',
      companyId,
      actorId: humanUserId,
      actorKind: 'user',
      payload: { meetingId, threadId, chairId, attendees, agenda },
    });
    rounds.start(meetingId, { kind: 'opening', messageId });
    return { meetingId, threadId };
  }

  return {
    /**
     * Start a meeting: pause the company, wait for its running turns, then open
     * the meeting. The first round goes on after this returns.
     */
    async callMeeting(args: CallMeetingArgs): Promise<CallMeetingResult> {
      const { companyId } = args;
      const attendees = invitedStaff(args);
      if (callingCompanies.has(companyId) || meetingsRepo.getActive(companyId)) {
        throw new Error('A meeting is already running. End it before you call another one.');
      }
      callingCompanies.add(companyId);
      try {
        // Waits for the turns that are already running.
        await orchestrator.pauseCompany(companyId, 'meeting');
        return openMeeting(args, attendees);
      } catch (err) {
        orchestrator.resumeCompany(companyId, 'meeting');
        throw err;
      } finally {
        callingCompanies.delete(companyId);
      }
    },

    /**
     * The operator interjects mid-meeting: posts the message, and starts a round
     * in which everybody answers it.
     */
    interject(meetingId: string, content: string): InterjectResult {
      const meeting = meetingsRepo.getById(meetingId);
      if (!meeting || meeting.status !== 'active') {
        throw new Error(`meeting-service: meeting not active: ${meetingId}`);
      }
      if (endingMeetings.has(meetingId)) {
        throw new Error(`meeting-service: meeting is ending: ${meetingId}`);
      }

      const messageId = messagesRepo.append({
        threadId: meeting.threadId,
        authorId: humanUserId,
        authorKind: 'user',
        content,
      });

      bus.emit({
        type: 'meeting.interjection',
        companyId: meeting.companyId,
        actorId: humanUserId,
        actorKind: 'user',
        payload: {
          meetingId,
          threadId: meeting.threadId,
          messageId,
        },
      });
      rounds.start(meetingId, { kind: 'interjection', messageId });

      return { messageId };
    },

    /**
     * End a meeting:
     *   1. Stop the running round and build the transcript.
     *   2. Ask the chair's model for a summary + action items. Any failure
     *      falls back to transcript-only minutes — never fails the end.
     *   3. Create tickets for action items.
     *   4. Update meeting row with minutes + action items.
     *   5. Resume the company orchestrator.
     *   6. Emit 'meeting.ended' event.
     */
    async endMeeting(meetingId: string): Promise<EndMeetingResult> {
      const meeting = meetingsRepo.getById(meetingId);
      if (!meeting) {
        throw new Error(`meeting-service: meeting not found: ${meetingId}`);
      }
      if (meeting.status !== 'active' || endingMeetings.has(meetingId)) {
        throw new Error(`meeting-service: meeting already ended: ${meetingId}`);
      }
      endingMeetings.add(meetingId);
      try {
        // 1. Nobody speaks any more. The transcript is the minutes' Discussion
        // section and the input to the chair's summary.
        await rounds.stop(meetingId);
        const transcript = buildTranscript(messagesRepo.listByThread(meeting.threadId), {
          employees: employeesRepo,
          human: 'You',
        });

        // 2. Chair summary + action items. Skipped for an empty meeting
        // (nothing to summarize) or when no model deps are wired.
        const attendeeIds = parseStringArray(meeting.attendeesJson);
        const { summary, actionItems: found } =
          transcript.length > 0
            ? await generateMinutes(meeting, attendeeIds, transcript)
            : NO_SUMMARY;
        const actionItems = found ?? [];

        const header = `# Meeting Minutes\n\n**Agenda:** ${meeting.agenda || '(none)'}`;
        const discussion = `## Discussion\n\n${transcript}`;
        const minutesMd =
          transcript.length === 0
            ? null
            : [
                header,
                summary && `## Summary\n\n${summary}`,
                found && `## Action Items\n\n${formatActionItems(found)}`,
                discussion,
              ]
                .filter(Boolean)
                .join('\n\n');

        // 3. Create tickets for any action items. One bad row must not fail
        // the meeting end (the company is still paused until step 5), so each
        // insert is isolated and a failure is logged and skipped.
        const ticketIds: string[] = [];
        for (const item of actionItems) {
          try {
            // They may have left during the meeting, or while the minutes were written.
            const meantFor = item.assigneeId ? employeesRepo.getById(item.assigneeId) : null;
            const assigneeId = meantFor && isStaff(meantFor) ? meantFor.id : null;
            const source = `Action item from the meeting "${meeting.agenda || 'Meeting'}".`;
            const ticketId = ticketsRepo.create({
              companyId: meeting.companyId,
              title: item.title,
              description:
                meantFor && !assigneeId
                  ? `${source} It was meant for ${meantFor.name}, who no longer works here.`
                  : source,
              priority: item.priority ?? 'medium',
              reporterId: humanUserId,
              reporterKind: 'system',
              assigneeId,
            });
            ticketIds.push(ticketId);
            emitTicketCreated(meeting, ticketId, { title: item.title, assigneeId });
          } catch (err) {
            logger.warn(`could not create a ticket for action item "${item.title}"`, err);
          }
        }

        // 4. Update meeting row.
        meetingsRepo.end(meetingId, {
          minutesMd: minutesMd ?? undefined,
          actionItemsJson: JSON.stringify(actionItems),
        });

        // 5. Resume the company.
        orchestrator.resumeCompany(meeting.companyId, 'meeting');

        // 6. Emit event.
        bus.emit({
          type: 'meeting.ended',
          companyId: meeting.companyId,
          actorId: humanUserId,
          actorKind: 'user',
          payload: {
            meetingId,
            threadId: meeting.threadId,
            minutesMd,
            actionItemCount: actionItems.length,
            ticketIds,
          },
        });

        return { minutesMd, actionItems, ticketIds };
      } finally {
        endingMeetings.delete(meetingId);
      }
    },

    /** Resolves when everybody has spoken in the rounds asked for so far. */
    roundsSettled: (meetingId: string): Promise<void> => rounds.settled(meetingId),

    /** Get the active meeting for a company (convenience accessor). */
    getActive(companyId: string): MeetingRow | null {
      return meetingsRepo.getActive(companyId);
    },
  };
}
