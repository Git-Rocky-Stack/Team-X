import type { ReactNode } from 'react';

import { guideActionById } from './guide-progress.js';
import type { GuideBlock, GuideSection } from './guide-types.js';

import { Lamp, Plate } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';

interface GuideReadingProps {
  topic: GuideSection;
  actionIds: readonly string[];
  onAction: (actionId: string) => void;
}

/** One topic, set for reading, with pads for the places it talks about. */
export function GuideReading({ topic, actionIds, onAction }: GuideReadingProps) {
  return (
    <Plate title={topic.title} data-user-guide-content={topic.id}>
      <div className="max-w-prose space-y-4 text-body">
        <p className="text-heading">{topic.summary}</p>
        {topic.blocks.map((block) => (
          <Block key={blockKey(block)} block={block} />
        ))}
      </div>
      {actionIds.length > 0 ? (
        <div className="mt-6 flex flex-wrap gap-2">
          {actionIds.map((actionId) => (
            <Button
              key={actionId}
              variant="outline"
              size="xs"
              onClick={() => onAction(actionId)}
              data-user-guide-action={actionId}
            >
              {guideActionById(actionId)?.label}
            </Button>
          ))}
        </div>
      ) : null}
    </Plate>
  );
}

function blockKey(block: GuideBlock): string {
  switch (block.kind) {
    case 'paragraph':
    case 'callout':
      return block.text;
    case 'terms':
      return block.items[0]?.term ?? block.kind;
    case 'steps':
    case 'bullets':
      return block.items[0] ?? block.kind;
  }
}

const ROWS = 'divide-y divide-hairline border-y border-hairline';

function Block({ block }: { block: GuideBlock }): ReactNode {
  switch (block.kind) {
    case 'paragraph':
      return <p>{block.text}</p>;
    case 'bullets':
      return (
        <ul className={ROWS}>
          {block.items.map((item) => (
            <li key={item} className="py-2">
              {item}
            </li>
          ))}
        </ul>
      );
    case 'steps':
      return (
        <ol className={ROWS}>
          {block.items.map((item, index) => (
            <li key={item} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-3 py-2">
              <span className="text-body-strong text-muted-foreground">{index + 1}</span>
              <span>{item}</span>
            </li>
          ))}
        </ol>
      );
    case 'terms':
      return (
        <dl className={ROWS}>
          {block.items.map(({ term, text }) => (
            <div key={term} className="grid grid-cols-[10rem_minmax(0,1fr)] gap-4 py-2">
              <dt className="text-body-strong">{term}</dt>
              <dd className="text-muted-foreground">{text}</dd>
            </div>
          ))}
        </dl>
      );
    case 'callout':
      return (
        <aside className="tray space-y-1 px-4 py-3">
          {block.tone === 'warning' ? (
            <Lamp label={block.title} tone="hold" />
          ) : (
            <p className="text-body-strong">{block.title}</p>
          )}
          <p className="text-muted-foreground">{block.text}</p>
        </aside>
      );
  }
}
