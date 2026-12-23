import type { ContextDropReason, PackedThreadContext } from '@team-x/shared-types';
import { MEMORY_TARGET_TOKEN_BUDGET_OPTIONS } from '@team-x/shared-types';
import { useState } from 'react';

import { type ContextNames, contextBlockTitle } from './context-titles.js';
import { LoadError } from './load-error.js';

import { Glass, Meter, Plate, Segmented, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { usePackedThreadContext } from '@/hooks/use-memory.js';
import { useRoutines } from '@/hooks/use-routines.js';
import { useTickets } from '@/hooks/use-tickets.js';
import { humanize, plural } from '@/lib/format.js';

const DROP_REASONS: Record<ContextDropReason, string> = {
  budget: 'Left out, no room',
  'category-cap': 'Left out, enough search results',
};

const BUDGET_OPTIONS = MEMORY_TARGET_TOKEN_BUDGET_OPTIONS.map((tokens) => ({
  value: String(tokens),
  label: tokens.toLocaleString(),
}));

function ContextTable({ context, names }: { context: PackedThreadContext; names: ContextNames }) {
  return (
    <Glass className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>Part</th>
            <th>Kind</th>
            <th>Sent</th>
            <th className="num">Tokens</th>
          </tr>
        </thead>
        <tbody>
          {context.packedTurns.length > 0 ? (
            <tr>
              <td>Latest {plural(context.packedTurns.length, 'message')}</td>
              <td className="text-muted-foreground">Chat</td>
              <td className="whitespace-nowrap text-muted-foreground">
                {context.packedTurns.some((turn) => turn.truncated) ? 'Cut to fit' : 'In full'}
              </td>
              <td className="num">{context.recentTurnTokens.toLocaleString()}</td>
            </tr>
          ) : null}
          {context.includedBlocks.map((block) => (
            <tr key={block.id}>
              <td>{contextBlockTitle(block, names)}</td>
              <td className="text-muted-foreground">{humanize(block.kind)}</td>
              <td className="whitespace-nowrap text-muted-foreground">
                {block.truncated ? 'Cut to fit' : 'In full'}
              </td>
              <td className="num">{block.tokenCount.toLocaleString()}</td>
            </tr>
          ))}
          {context.droppedBlocks.map((drop) => (
            <tr key={drop.blockId} data-memory-dropped-block={drop.blockId}>
              <td className="text-muted-foreground">{humanize(drop.kind)}</td>
              <td className="text-muted-foreground">{humanize(drop.kind)}</td>
              <td className="text-hold">{DROP_REASONS[drop.reason]}</td>
              <td className="num text-muted-foreground">{drop.estimatedTokens.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Glass>
  );
}

interface MemoryContextProps {
  companyId: string;
  threadId: string;
  /** The workspace setting. The choice here only previews another size. */
  defaultBudget: number;
  recentTurnLimit: number;
}

/** What the next run on the thread would be sent, and what would not fit. */
export function MemoryContext({
  companyId,
  threadId,
  defaultBudget,
  recentTurnLimit,
}: MemoryContextProps) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [showText, setShowText] = useState(false);
  const { data: tickets = [] } = useTickets(companyId);
  const { data: routines = [] } = useRoutines(companyId);
  const budget = chosen ?? defaultBudget;
  const context = usePackedThreadContext(companyId, threadId, {
    targetTokenBudget: budget,
    recentTurnLimit,
  });

  function body() {
    if (context.isLoading) return <SubviewState state="loading" title="Packing context" />;
    if (!context.data) {
      return (
        <LoadError
          inPlate
          title="The context could not be packed"
          error={context.error}
          onRetry={() => void context.refetch()}
        />
      );
    }
    const { usedTokens, packedTurns, includedBlocks, droppedBlocks, systemAddendum } = context.data;
    if (packedTurns.length + includedBlocks.length + droppedBlocks.length === 0) {
      return <SubviewState state="empty" title="Nothing to send yet" />;
    }
    return (
      <>
        <div className="flex items-center gap-3">
          <Meter className="flex-1" label="Token budget used" value={usedTokens / budget} />
          <span className="text-caption tabular-nums text-muted-foreground">
            {usedTokens.toLocaleString()} of {budget.toLocaleString()} tokens
          </span>
        </div>
        <ContextTable context={context.data} names={{ tickets, routines }} />
        {systemAddendum.trim() ? (
          <>
            <Button size="xs" variant="outline" onClick={() => setShowText((shown) => !shown)}>
              {showText ? 'Hide Text' : 'Show Text'}
            </Button>
            {showText ? (
              <pre className="tray max-h-96 overflow-y-auto whitespace-pre-wrap break-words px-4 py-3 text-code-sm">
                {systemAddendum}
              </pre>
            ) : null}
          </>
        ) : null}
      </>
    );
  }

  return (
    <Plate
      title="Sent with the next run"
      action={
        <Segmented
          label="Token budget"
          showLabel
          options={BUDGET_OPTIONS}
          value={String(budget)}
          onChange={(value) => setChosen(Number(value))}
        />
      }
      bodyClassName="space-y-4"
    >
      {body()}
    </Plate>
  );
}
