import type {
  ChatMessage,
  Employee,
  TicketDetail,
  TicketPriority,
  TicketStatus,
} from '@team-x/shared-types';

import { parseLabels } from './ticket-labels.js';

import {
  DetailBody,
  DetailHeader,
  DetailSection,
  Lamp,
  LinkList,
  LinkPicker,
  LinkRow,
  Message,
  MessageComposer,
  MessageNote,
  SubviewState,
} from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { EmployeeOptions } from '@/components/ui/employee-options.js';
import { Field } from '@/components/ui/field.js';
import { FormError } from '@/components/ui/form-error.js';
import { NativeSelect } from '@/components/ui/native-select.js';
import { RichText } from '@/components/ui/rich-text.js';
import { ThreadMemoryCard } from '@/features/memory/thread-memory-card.js';
import { useEveryEmployee } from '@/hooks/use-employees.js';
import {
  useAttachFile,
  useDetachFile,
  useTicketAttachments,
} from '@/hooks/use-ticket-attachments.js';
import {
  useAddTicketComment,
  useAddTicketParticipant,
  useAssignTicket,
  useRemoveTicketParticipant,
  useTicketDetail,
  useUpdateTicket,
} from '@/hooks/use-tickets.js';
import { useVaultFiles } from '@/hooks/use-vault.js';
import { formatDate } from '@/lib/format.js';
import { PRIORITIES, TICKET_STATUSES, workLabel } from '@/lib/work-labels.js';
import { useAppStore } from '@/store/app-store.js';

interface TicketDetailPanelProps {
  ticketId: string;
  employees: Employee[];
  onClose?: () => void;
}

export function TicketDetailPanel({ ticketId, employees, onClose }: TicketDetailPanelProps) {
  const setActiveTicketId = useAppStore((s) => s.setActiveTicketId);
  const closeDetail = onClose ?? (() => setActiveTicketId(null));
  const { data: detail, isError, refetch } = useTicketDetail(ticketId);
  const { data: everyone = employees } = useEveryEmployee(detail?.companyId ?? null);

  if (!detail) {
    return (
      <div data-ticket-detail-state={isError ? 'error' : 'loading'}>
        <DetailHeader title="Ticket" onClose={closeDetail} />
        {isError ? (
          <SubviewState
            state="error"
            title="This ticket could not be loaded"
            action={
              <Button size="xs" variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        ) : (
          <SubviewState state="loading" title="Loading ticket" />
        )}
      </div>
    );
  }

  const status = workLabel(TICKET_STATUSES, detail.status);
  const priority = workLabel(PRIORITIES, detail.priority);
  const labels = parseLabels(detail.labelsJson);
  const facts = [
    `${priority.label} priority`,
    detail.dueAt ? `due ${formatDate(detail.dueAt)}` : null,
    detail.closedAt ? `closed ${formatDate(detail.closedAt)}` : null,
    labels.length > 0 ? labels.join(', ') : null,
  ].filter((fact) => fact !== null);

  return (
    <div className="flex h-full flex-col" data-ticket-detail="">
      <DetailHeader
        title={detail.title}
        onClose={closeDetail}
        meta={
          <>
            <Lamp label={status.label} tone={status.tone} />
            <span>{facts.join(', ')}</span>
          </>
        }
      />
      <DetailBody>
        {detail.description ? (
          <RichText className="text-body">{detail.description}</RichText>
        ) : null}
        <TicketControls detail={detail} employees={employees} everyone={everyone} />
        <Participants detail={detail} employees={employees} />
        <Attachments ticketId={ticketId} companyId={detail.companyId} />
        <Discussion
          // Assigning a ticket posts its title and description. Both are shown above.
          messages={detail.messages.filter(({ id }) => id !== detail.openingMessageId)}
          employees={everyone}
        />
        {detail.threadId ? (
          <ThreadMemoryCard companyId={detail.companyId} threadId={detail.threadId} />
        ) : null}
      </DetailBody>
      <CommentComposer key={ticketId} ticketId={ticketId} />
    </div>
  );
}

interface TicketSectionProps {
  detail: TicketDetail;
  employees: Employee[];
}

function TicketControls({
  detail,
  employees,
  everyone,
}: TicketSectionProps & { everyone: Employee[] }) {
  const update = useUpdateTicket();
  const assign = useAssignTicket();
  const failure = update.error ?? assign.error;

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Status" htmlFor="ticket-detail-status">
          <NativeSelect
            id="ticket-detail-status"
            value={detail.status}
            disabled={update.isPending}
            onChange={(event) =>
              update.mutate({ ticketId: detail.id, status: event.target.value as TicketStatus })
            }
          >
            {TICKET_STATUSES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Priority" htmlFor="ticket-detail-priority">
          <NativeSelect
            id="ticket-detail-priority"
            value={detail.priority}
            disabled={update.isPending}
            onChange={(event) =>
              update.mutate({ ticketId: detail.id, priority: event.target.value as TicketPriority })
            }
          >
            {PRIORITIES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Assignee" htmlFor="ticket-detail-assignee" className="col-span-2">
          <NativeSelect
            id="ticket-detail-assignee"
            value={detail.assigneeId ?? ''}
            disabled={assign.isPending}
            onChange={(event) =>
              assign.mutate({ ticketId: detail.id, assigneeId: event.target.value })
            }
          >
            {/* Work can change hands but not go back to nobody, so this is only a starting value. */}
            {detail.assigneeId ? null : (
              <option value="" disabled>
                Unassigned
              </option>
            )}
            <EmployeeOptions
              employees={employees}
              chosenId={detail.assigneeId}
              everyone={everyone}
            />
          </NativeSelect>
        </Field>
      </div>
      <FormError error={failure} />
    </div>
  );
}

function Participants({ detail, employees }: TicketSectionProps) {
  const add = useAddTicketParticipant();
  const remove = useRemoveTicketParticipant();
  const joined = new Set(detail.participants.map((participant) => participant.id));
  const available = employees.filter(
    (employee) => employee.companyId === detail.companyId && !joined.has(employee.id),
  );

  return (
    <DetailSection title="People">
      <div className="space-y-2" data-ticket-participants="">
        {detail.participants.length > 0 ? (
          <LinkList>
            {detail.participants.map((participant) => (
              <LinkRow
                key={participant.id}
                primary={participant.name}
                secondary={
                  participant.id === detail.assigneeId
                    ? `${participant.title}, assignee`
                    : participant.title
                }
                removeLabel={`Remove ${participant.name} from ticket`}
                onRemove={() => remove.mutate({ ticketId: detail.id, employeeId: participant.id })}
                disabled={remove.isPending}
              />
            ))}
          </LinkList>
        ) : null}
        <LinkPicker
          label="Add ticket participant"
          placeholder="Add someone to the discussion"
          options={available.map((employee) => ({
            value: employee.id,
            label: `${employee.name}, ${employee.title}`,
          }))}
          onPick={(employeeId) => add.mutate({ ticketId: detail.id, employeeId })}
          disabled={add.isPending}
        />
        <FormError error={add.error ?? remove.error} />
      </div>
    </DetailSection>
  );
}

function Attachments({ ticketId, companyId }: { ticketId: string; companyId: string }) {
  const attachmentsQuery = useTicketAttachments(ticketId);
  const attachments = attachmentsQuery.data ?? [];
  const vaultQuery = useVaultFiles(companyId);
  const vaultFiles = vaultQuery.data ?? [];
  const attach = useAttachFile();
  const detach = useDetachFile();
  const attached = new Set(attachments.map((attachment) => attachment.fileId));
  const available = vaultFiles.filter((file) => !attached.has(file.id));

  return (
    <DetailSection title="Files">
      <div className="space-y-2">
        {attachments.length > 0 ? (
          <LinkList>
            {attachments.map((attachment) => (
              <LinkRow
                key={attachment.id}
                primary={attachment.fileName ?? 'File'}
                removeLabel={`Remove attachment ${attachment.fileName ?? 'File'}`}
                onRemove={() => detach.mutate({ ticketId, fileId: attachment.fileId })}
                disabled={detach.isPending}
              />
            ))}
          </LinkList>
        ) : null}
        {vaultQuery.isSuccess && vaultFiles.length === 0 ? (
          <p className="text-caption text-muted-foreground">
            The vault is empty. Upload a file there to attach it here.
          </p>
        ) : null}
        <LinkPicker
          label="Attach a vault file"
          placeholder="Attach a file from the vault"
          options={available.map((file) => ({ value: file.id, label: file.originalName }))}
          onPick={(fileId) => attach.mutate({ ticketId, fileId })}
          disabled={attach.isPending}
          describedBy="ticket-files-hint"
        />
        {attachments.length > 0 || available.length > 0 ? (
          <p id="ticket-files-hint" className="text-caption text-muted-foreground">
            The next time an employee works on this ticket, their provider or runtime gets these
            names and the text of the last four text files, as it was at the upload, long ones in
            part. Of a file that can hold passwords, such as .env, credentials.json or secrets.yaml,
            they get only the name.
          </p>
        ) : null}
        <FormError
          error={attach.error ?? detach.error ?? attachmentsQuery.error ?? vaultQuery.error}
        />
      </div>
    </DetailSection>
  );
}

function Discussion({ messages, employees }: { messages: ChatMessage[]; employees: Employee[] }) {
  return (
    <DetailSection title="Discussion">
      {messages.length === 0 ? (
        <p className="text-caption text-muted-foreground">Nothing said yet.</p>
      ) : (
        <div className="space-y-3">
          {messages.map((message) =>
            message.authorKind === 'system' ? (
              <MessageNote key={message.id}>{message.content}</MessageNote>
            ) : (
              <Message
                key={message.id}
                mine={message.authorKind === 'user'}
                author={
                  message.authorKind === 'user'
                    ? 'You'
                    : (employees.find((employee) => employee.id === message.authorId)?.name ??
                      'Former employee')
                }
              >
                {message.content}
              </Message>
            ),
          )}
        </div>
      )}
    </DetailSection>
  );
}

function CommentComposer({ ticketId }: { ticketId: string }) {
  const addComment = useAddTicketComment();
  return (
    <MessageComposer
      label="Add a comment"
      submitLabel="Comment"
      pending={addComment.isPending}
      error={addComment.error}
      onSend={(content, sent) => addComment.mutate({ ticketId, content }, { onSuccess: sent })}
    />
  );
}
