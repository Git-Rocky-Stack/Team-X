import type { AssembledContextBlock, Routine, Ticket } from '@team-x/shared-types';

import { humanize } from '@/lib/format.js';

export interface ContextNames {
  tickets: readonly Pick<Ticket, 'id' | 'title'>[];
  routines: readonly Pick<Routine, 'id' | 'name'>[];
}

type TitledBlock = Pick<AssembledContextBlock, 'kind' | 'title' | 'sourceRefId'>;

/** Titles are written for the model: they repeat the kind and name some records by raw id. */
export function contextBlockTitle(
  { kind, title, sourceRefId }: TitledBlock,
  { tickets, routines }: ContextNames,
): string {
  switch (kind) {
    case 'ticket':
      return tickets.find((ticket) => ticket.id === sourceRefId)?.title ?? 'Deleted ticket';
    case 'routine': {
      const routineId = title.replace(/^Routine Run /, '');
      return routines.find((routine) => routine.id === routineId)?.name ?? 'Deleted routine';
    }
    case 'approval':
      return humanize(title.replace(/^Approval /, ''));
    case 'retrieval': {
      const source = /^Retrieved (\S+)/.exec(title)?.[1];
      return source ? `Found in ${humanize(source).toLowerCase()}` : 'Found by search';
    }
    case 'project':
    case 'goal':
    case 'artifact':
      return title.replace(/^(Project|Goal|Artifact) /, '');
    default:
      return humanize(title.toLowerCase());
  }
}
