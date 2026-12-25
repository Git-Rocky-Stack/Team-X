import type { ReactNode } from 'react';

import { LatchPad } from './latch-pad';
import { Screws } from './screws';

export interface SubTab<T extends string> {
  value: T;
  label: string;
}

interface SubTabsProps<T extends string> {
  tabs: readonly SubTab<T>[];
  value: T;
  onChange: (next: T) => void;
  /** Accessible name for the strip, e.g. "Dashboard views". */
  label: string;
  /** Controls that share the strip, right-aligned. */
  trailing?: ReactNode;
}

/** The one sub-navigation: a plate of latching pads at the top of the rack. */
export function SubTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  trailing,
}: SubTabsProps<T>) {
  return (
    <nav
      aria-label={label}
      className="plate sticky top-0 z-10 flex shrink-0 flex-wrap items-center gap-1 px-8 py-2"
    >
      <Screws />
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <LatchPad
            key={tab.value}
            on={active}
            aria-current={active ? 'page' : undefined}
            onClick={() => onChange(tab.value)}
            className="h-9 px-3"
          >
            {tab.label}
          </LatchPad>
        );
      })}
      {trailing ? <div className="ml-auto flex items-center gap-2">{trailing}</div> : null}
    </nav>
  );
}
