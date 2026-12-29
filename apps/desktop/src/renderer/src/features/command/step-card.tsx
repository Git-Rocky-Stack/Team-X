import type { AgentStepPayload } from '@team-x/shared-types';
import type { ReactNode } from 'react';

import {
  narrowDelegationMade,
  narrowError,
  narrowReviewPending,
  narrowText,
  narrowTicketCreated,
  narrowToolCall,
  narrowToolResult,
  stringifyStepValue,
} from './step-card-narrow.js';

import { Lamp, type LampTone, Tag } from '@/components/console/index.js';
import { RichText } from '@/components/ui/rich-text.js';
import { useTickets } from '@/hooks/use-tickets.js';
import { humanize } from '@/lib/format.js';
import { useAppStore } from '@/store/app-store.js';

interface StepRowProps {
  step: AgentStepPayload;
  title: string;
  /** Lit only for steps that changed something, need someone, or failed. */
  tone?: LampTone;
  /** Tool name, beside the title. */
  detail?: string;
  spoken: string;
  children?: ReactNode;
}

function StepRow({ step, title, tone, detail, spoken, children }: StepRowProps) {
  return (
    <article
      tabIndex={-1}
      aria-label={`Step ${step.stepIndex + 1}: ${spoken}`}
      data-step-kind={step.kind}
      className="space-y-2 px-4 py-3"
    >
      <header className="flex items-center gap-3">
        {tone ? (
          <Lamp label={title} tone={tone} />
        ) : (
          <span className="text-silk text-muted-foreground">{title}</span>
        )}
        {detail ? <Tag mono>{detail}</Tag> : null}
        <span className="ml-auto text-caption tabular-nums text-muted-foreground">
          Step {step.stepIndex + 1}
        </span>
      </header>
      {children}
    </article>
  );
}

/** The ticket a step is about. The step carries only its id. */
function TicketTitle({ ticketId }: { ticketId: string }) {
  const companyId = useAppStore((s) => s.companyId);
  const { data: tickets = [] } = useTickets(companyId);
  const title = tickets.find((ticket) => ticket.id === ticketId)?.title;
  return title ? <p className="truncate text-body-sm text-muted-foreground">{title}</p> : null;
}

/** Raw tool traffic: closed until someone asks, so the transcript stays readable. */
function StepData({ name, value }: { name: string; value: unknown }) {
  return (
    <details className="group">
      <summary className="inline-block rounded-inset text-caption text-muted-foreground hover:text-foreground">
        <span className="group-open:hidden">Show {name}</span>
        <span className="hidden group-open:inline">Hide {name}</span>
      </summary>
      <pre className="glass mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words px-3 py-2 text-code-sm">
        {stringifyStepValue(value)}
      </pre>
    </details>
  );
}

const REVIEW_LAMP: Record<string, { title: string; tone: LampTone }> = {
  approved: { title: 'Review approved', tone: 'go' },
  changes_requested: { title: 'Changes requested', tone: 'hold' },
  rejected: { title: 'Review rejected', tone: 'fault' },
};

/** One step of an agent run, as a row of the run's transcript. */
export function StepCard({ step }: { step: AgentStepPayload }) {
  switch (step.kind) {
    case 'plan':
      return (
        <StepRow step={step} title="Plan" spoken="planning">
          <RichText className="text-body-sm">{narrowText(step.data).text}</RichText>
        </StepRow>
      );

    case 'tool_call': {
      const { toolName, args } = narrowToolCall(step.data);
      return (
        <StepRow
          step={step}
          title="Tool call"
          detail={toolName}
          spoken={`calling tool ${toolName}`}
        >
          <StepData name="arguments" value={args} />
        </StepRow>
      );
    }

    case 'tool_result': {
      const { toolName, result } = narrowToolResult(step.data);
      return (
        <StepRow
          step={step}
          title="Tool result"
          detail={toolName}
          spoken={`result from ${toolName}`}
        >
          <StepData name="result" value={result} />
        </StepRow>
      );
    }

    case 'answer':
      return (
        <StepRow step={step} title="Answer" tone="go" spoken="answer">
          <RichText className="text-body">{narrowText(step.data).text}</RichText>
        </StepRow>
      );

    case 'error': {
      const { reason, message } = narrowError(step.data);
      if (reason === 'canceled') {
        return <StepRow step={step} title="Stopped" tone="off" spoken="stopped" />;
      }
      return (
        <StepRow step={step} title="Error" tone="fault" spoken="error">
          <p className="text-body-sm">{message || humanize(reason)}</p>
          {message ? (
            <p className="text-caption text-muted-foreground">Reason: {humanize(reason)}</p>
          ) : null}
        </StepRow>
      );
    }

    case 'ticket_created': {
      const { title } = narrowTicketCreated(step.data);
      return (
        <StepRow
          step={step}
          title="Ticket filed"
          tone="go"
          spoken={`ticket created, ${title || 'untitled'}`}
        >
          <p className="text-body-sm">{title || 'Untitled ticket'}</p>
        </StepRow>
      );
    }

    case 'delegation_made': {
      const { ticketId, assigneeName } = narrowDelegationMade(step.data);
      return (
        <StepRow
          step={step}
          title="Delegated"
          tone="go"
          spoken={`delegated to ${assigneeName || 'an employee'}`}
        >
          <p className="text-body-sm">
            {assigneeName ? `Handed to ${assigneeName}.` : 'Handed to an employee.'}
          </p>
          <TicketTitle ticketId={ticketId} />
        </StepRow>
      );
    }

    case 'review_pending': {
      const { ticketId, outcome } = narrowReviewPending(step.data);
      const lamp = REVIEW_LAMP[outcome] ?? { title: 'In review', tone: 'hold' as const };
      return (
        <StepRow
          step={step}
          title={lamp.title}
          tone={lamp.tone}
          spoken={`review ${outcome ? humanize(outcome).toLowerCase() : 'pending'}`}
        >
          <TicketTitle ticketId={ticketId} />
        </StepRow>
      );
    }

    default: {
      const unhandled: never = step.kind;
      return unhandled;
    }
  }
}
