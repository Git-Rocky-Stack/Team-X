import type { GpuInventory, PrivacyTier } from '@team-x/shared-types';
import type { ReactNode } from 'react';

import { SystemLamps } from './system-lamps.js';

import { useGpuInventory, usePoolStatus } from '@/hooks/use-local-gguf.js';
import { usePrivacySettings } from '@/hooks/use-settings.js';
import { useUsageToday } from '@/hooks/use-usage-today.js';
import { formatCompact, plural } from '@/lib/format.js';
import { cn } from '@/lib/utils.js';
import { useAppStore } from '@/store/app-store.js';

/** What each tier allows, in the words the operator chose it by. */
const PRIVACY_WORD: Record<PrivacyTier, string> = {
  local: 'Local only',
  'open-source-cloud': 'Open-weight cloud',
  'proprietary-cloud': 'Any provider',
};

/** Installed VRAM on the best backend. Usage is not probed, so none is claimed. */
function vramReadout(gpu: GpuInventory | undefined): string {
  if (!gpu) return 'Probing';
  const backend = [gpu.cuda, gpu.rocm, gpu.metal, gpu.vulkan].find((b) => b.devices.length > 0);
  if (!backend) return 'CPU only';
  const totalMb = backend.devices.reduce((sum, device) => sum + device.vramMb, 0);
  return `${Math.round(totalMb / 1024)} GB`;
}

function Cell({
  label,
  className,
  children,
}: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex items-baseline gap-2', className)}>
      <dt className="text-silk text-muted-foreground">{label}</dt>
      <dd className="text-caption tabular-nums">{children}</dd>
    </div>
  );
}

/** Bottom plate: what needs attention on the left, the machine underneath on the right. */
export function StatusStrip() {
  const companyId = useAppStore((s) => s.companyId);
  const { data: pool } = usePoolStatus();
  const { data: gpu } = useGpuInventory();
  const { data: privacy } = usePrivacySettings();
  const { data: usage } = useUsageToday(companyId);

  return (
    <footer
      aria-label="System status"
      className="plate flex h-10 shrink-0 items-center gap-6 overflow-hidden whitespace-nowrap px-8"
      data-status-strip=""
    >
      <span aria-hidden="true" className="screw screw-tl screw-middle" />
      <span aria-hidden="true" className="screw screw-br screw-middle" />
      <SystemLamps />
      <dl className="ml-auto flex items-center gap-6">
        <Cell label="Models">
          {pool ? `${pool.loaded.length} of ${pool.maxConcurrent} loaded` : 'Probing'}
        </Cell>
        <Cell label="VRAM" className="hidden xl:flex">
          {vramReadout(gpu)}
        </Cell>
        <Cell label="Tokens" className="hidden xl:flex">
          {formatCompact(usage?.tokens ?? 0)}
        </Cell>
        <Cell label="Privacy">{privacy ? PRIVACY_WORD[privacy.maxTier] : 'Probing'}</Cell>
        {privacy && privacy.blockedProviders.length > 0 ? (
          <Cell label="Blocked">{plural(privacy.blockedProviders.length, 'provider')}</Cell>
        ) : null}
      </dl>
      <span className="text-silk tabular-nums text-muted-foreground" data-app-version="">
        Version {__APP_VERSION__}
      </span>
    </footer>
  );
}
