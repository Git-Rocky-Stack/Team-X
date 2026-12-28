import type { DragEvent, ReactNode } from 'react';

import { Lamp, type LampTone } from './lamp.js';
import { Plate } from './plate.js';

export interface BoardColumn<S extends string> {
  value: S;
  label: string;
  tone: LampTone;
}

interface BoardProps<S extends string, T extends { id: string; status: S }> {
  columns: readonly BoardColumn<S>[];
  items: readonly T[];
  /** Dropping a card on another column. */
  onMove: (item: T, status: S) => void;
  renderCard: (item: T) => ReactNode;
}

/**
 * Status board: one display per status, soft keys you drag between them. The
 * four lanes stand side by side, and two by two when the window is narrow.
 */
export function Board<S extends string, T extends { id: string; status: S }>({
  columns,
  items,
  onMove,
  renderCard,
}: BoardProps<S, T>) {
  function handleDrop(event: DragEvent, status: S) {
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain');
    const item = items.find((candidate) => candidate.id === id);
    if (item && item.status !== status) onMove(item, status);
  }

  return (
    <Plate data-board="" bodyClassName="flex flex-col">
      <div className="grid flex-1 grid-cols-2 gap-2 xl:grid-cols-4">
        {columns.map((column) => {
          const cards = items.filter((item) => item.status === column.value);
          return (
            <section
              key={column.value}
              aria-label={column.label}
              data-board-column={column.value}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
              }}
              onDrop={(event) => handleDrop(event, column.value)}
              className="glass flex min-w-0 flex-col gap-2 p-2"
            >
              <h2 className="flex h-8 items-center justify-between px-1">
                <Lamp label={column.label} tone={column.tone} />
                <span className="text-code-sm tabular-nums text-muted-foreground">
                  {cards.length}
                </span>
              </h2>
              {cards.length === 0 ? (
                <p className="px-1 py-3 text-caption text-muted-foreground">Empty</p>
              ) : (
                cards.map((item) => (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/plain', item.id);
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    {renderCard(item)}
                  </div>
                ))
              )}
            </section>
          );
        })}
      </div>
    </Plate>
  );
}
