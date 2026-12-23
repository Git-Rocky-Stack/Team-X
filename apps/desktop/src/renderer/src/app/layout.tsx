import type { Employee } from '@team-x/shared-types';
import type { ReactNode } from 'react';

import { Sidenav } from './sidenav.js';
import { StatusStrip } from './status-strip.js';
import { TeamRail } from './team-rail.js';
import { TopBar } from './top-bar.js';

import { useUsageEventSync } from '@/hooks/use-usage-today.js';
import { useAppStore } from '@/store/app-store.js';

interface AppLayoutProps {
  employees: Employee[];
  onHireClick: () => void;
  onCommandClick: () => void;
  children: ReactNode;
}

/** The rack: every region is its own plate, with a seam of chassis between them. */
export function AppLayout({ employees, onHireClick, onCommandClick, children }: AppLayoutProps) {
  useUsageEventSync(useAppStore((s) => s.companyId));

  return (
    <div className="flex h-screen flex-col gap-1 overflow-hidden p-1">
      <a
        href="#content"
        className="pad pad-lit sr-only z-50 px-4 py-3 text-button focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <TopBar onCommandClick={onCommandClick} />
      <div className="flex min-h-0 flex-1 gap-1">
        <Sidenav employees={employees} />
        {/* The scrollbar runs in the seam, so plates keep their width when it appears. */}
        <main
          id="content"
          tabIndex={-1}
          className="-mr-1 min-w-0 flex-1 overflow-y-auto outline-none [scrollbar-gutter:stable]"
        >
          {children}
        </main>
        <TeamRail employees={employees} onHireClick={onHireClick} />
      </div>
      <StatusStrip />
    </div>
  );
}
