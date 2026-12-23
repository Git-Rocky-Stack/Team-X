import type { HardwareProfile } from '@team-x/shared-types';

/** A plain machine without a GPU; override what the test is about. */
export function makeHardwareProfile(overrides: Partial<HardwareProfile> = {}): HardwareProfile {
  return {
    cpuCores: 4,
    totalRamGb: 16,
    gpuDetected: false,
    gpuName: null,
    gpuVramGb: null,
    platform: 'win32',
    ...overrides,
  };
}
