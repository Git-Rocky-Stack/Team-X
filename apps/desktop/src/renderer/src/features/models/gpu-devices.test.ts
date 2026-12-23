import type { GpuInventory } from '@team-x/shared-types';
import { describe, expect, it } from 'vitest';

import { installedCards } from './gpu-devices.js';

const NONE_FOUND = { available: false, devices: [] };

function inventory(over: Partial<GpuInventory>): GpuInventory {
  return {
    detectedAt: 0,
    cuda: NONE_FOUND,
    rocm: NONE_FOUND,
    vulkan: NONE_FOUND,
    metal: NONE_FOUND,
    cpu: { cores: 8, ramMb: 32_768 },
    ...over,
  } as GpuInventory;
}

const RTX = 'NVIDIA GeForce RTX 4090';

describe('installedCards', () => {
  it('lists a card once when several backends report it', () => {
    const cards = installedCards(
      inventory({
        cuda: { available: true, devices: [{ name: RTX, vramMb: 24_564, backend: 'cuda' }] },
        vulkan: { available: true, devices: [{ name: RTX, vramMb: 0, backend: 'vulkan' }] },
      }),
    );
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ name: RTX, vramMb: 24_564, backends: ['CUDA', 'Vulkan'] });
  });

  it('takes the memory from whichever probe could read it', () => {
    const cards = installedCards(
      inventory({
        rocm: { available: true, devices: [{ name: 'RX 7900', vramMb: 0, backend: 'rocm' }] },
        vulkan: {
          available: true,
          devices: [{ name: 'RX 7900', vramMb: 24_000, backend: 'vulkan' }],
        },
      }),
    );
    expect(cards[0]?.vramMb).toBe(24_000);
  });

  it('keeps two identical cards apart', () => {
    const pair = [
      { name: RTX, vramMb: 24_564, backend: 'cuda' as const },
      { name: RTX, vramMb: 24_564, backend: 'cuda' as const },
    ];
    const cards = installedCards(
      inventory({
        cuda: { available: true, devices: pair },
        vulkan: {
          available: true,
          devices: pair.map((device) => ({ ...device, backend: 'vulkan' as const })),
        },
      }),
    );
    expect(cards).toHaveLength(2);
    expect(cards.map((card) => card.backends)).toEqual([
      ['CUDA', 'Vulkan'],
      ['CUDA', 'Vulkan'],
    ]);
  });

  it('reports memory nobody could read as null, not zero', () => {
    const cards = installedCards(
      inventory({
        vulkan: { available: true, devices: [{ name: 'Iris Xe', vramMb: 0, backend: 'vulkan' }] },
      }),
    );
    expect(cards[0]?.vramMb).toBeNull();
  });
});
