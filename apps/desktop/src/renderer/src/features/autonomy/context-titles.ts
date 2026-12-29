import type { AssembledContextBlock, Ticket } from '@team-x/shared-types';

import { humanize } from '@/lib/format.js';

export interface ContextNames {
  tickets: readonly Pick<Ticket, 'id' | 'title'>[];
}

type TitledBlock = Pick<AssembledContextBlock, 'kind' | 'title' | 'sourceRefId'>;

/** Titles are written for the model: they repeat the kind and name a ticket by its raw id. */
export function contextBlockTitle(
  { kind, title, sourceRefId }: TitledBlock,
  { tickets }: ContextNames,
): string {
  switch (kind) {
    case 'ticket':
      // The files of a ticket come in a block of their own.
      if (sourceRefId === null) return title;
      return tickets.find((ticket) => ticket.id === sourceRefId)?.title ?? 'Deleted ticket';
    case 'routine':
      return title.replace(/^Routine Run /, '');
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
