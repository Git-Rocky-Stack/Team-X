import type { GpuBackend, GpuInventory } from '@team-x/shared-types';

/** GPU backends, best first. */
export const GPU_BACKENDS: ReadonlyArray<{ key: Exclude<GpuBackend, 'cpu'>; label: string }> = [
  { key: 'cuda', label: 'CUDA' },
  { key: 'rocm', label: 'ROCm' },
  { key: 'vulkan', label: 'Vulkan' },
  { key: 'metal', label: 'Metal' },
];

export interface GpuCard {
  key: string;
  name: string;
  /** Null when no probe could read it. */
  vramMb: number | null;
  /** Backends that can drive the card. */
  backends: string[];
}

/**
 * The cards in the machine. Each backend probe lists the cards it can drive,
 * so one card arrives once per backend, and only some probes can read its
 * memory (the others report 0). Two of the same card stay two: the second
 * "RTX 4090" one probe reports is the second one every probe reports.
 */
export function installedCards(inventory: GpuInventory): GpuCard[] {
  const cards = new Map<string, GpuCard>();
  for (const { key: backend, label } of GPU_BACKENDS) {
    const seen = new Map<string, number>();
    for (const device of inventory[backend].devices) {
      const nth = (seen.get(device.name) ?? 0) + 1;
      seen.set(device.name, nth);
      const key = `${device.name} ${nth}`;
      const card = cards.get(key) ?? { key, name: device.name, vramMb: null, backends: [] };
      card.vramMb ??= device.vramMb > 0 ? device.vramMb : null;
      card.backends.push(label);
      cards.set(key, card);
    }
  }
  return [...cards.values()];
}
