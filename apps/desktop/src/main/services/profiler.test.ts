import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock node:os before import
vi.mock('node:os', () => ({
  cpus: () => Array.from({ length: 8 }, () => ({})),
  totalmem: () => 16 * 1024 ** 3, // 16 GB
  platform: () => 'win32',
}));

const probe = vi.hoisted(() => vi.fn<(command: string) => string>());
vi.mock('node:child_process', () => ({ execFileSync: probe }));

const NVIDIA = 'NVIDIA GeForce RTX 3070, 8192 MiB, 551.23\n';
const missing = (command: string): never => {
  throw new Error(`${command} not found`);
};
/** No NVIDIA driver; Windows lists these adapters. */
const adapters = (...list: Array<{ Name: string; AdapterRAM: number | null }>) =>
  probe.mockImplementation((command) =>
    command === 'powershell.exe' ? JSON.stringify(list) : missing(command),
  );

// Import after mocks
const { detectHardware, clearProfileCache } = await import('./profiler.js');

beforeEach(() => {
  probe.mockImplementation((command) => (command === 'nvidia-smi' ? NVIDIA : missing(command)));
});

afterEach(() => {
  clearProfileCache();
});

describe('detectHardware', () => {
  it('detects CPU, RAM, and GPU from mocked system', () => {
    const profile = detectHardware();
    expect(profile.cpuCores).toBe(8);
    expect(profile.totalRamGb).toBe(16);
    expect(profile.gpuDetected).toBe(true);
    expect(profile.gpuName).toBe('NVIDIA GeForce RTX 3070');
    expect(profile.gpuVramGb).toBe(8);
    expect(profile.platform).toBe('win32');
  });

  it('caches the result across calls', () => {
    const first = detectHardware();
    const second = detectHardware();
    expect(first).toBe(second); // same reference
  });

  it('returns fresh result after clearProfileCache', () => {
    const first = detectHardware();
    clearProfileCache();
    const second = detectHardware();
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
  });
});

describe('detectHardware without an NVIDIA card', () => {
  it('takes the adapter with the most memory', () => {
    adapters(
      { Name: 'Intel(R) UHD Graphics', AdapterRAM: 1024 ** 3 },
      { Name: 'AMD Radeon RX 550', AdapterRAM: 2 * 1024 ** 3 },
    );
    expect(detectHardware()).toMatchObject({ gpuName: 'AMD Radeon RX 550', gpuVramGb: 2 });
  });

  it('does not report the 4 GB that Windows caps every larger card at', () => {
    adapters({ Name: 'AMD Radeon RX 7900', AdapterRAM: 4_293_918_720 });
    expect(detectHardware()).toMatchObject({ gpuDetected: true, gpuVramGb: null });
  });

  it('finds none among the displays Windows makes up', () => {
    adapters(
      { Name: 'Microsoft Basic Display Adapter', AdapterRAM: 0 },
      { Name: 'Microsoft Remote Display Adapter', AdapterRAM: null },
    );
    expect(detectHardware()).toMatchObject({ gpuDetected: false, gpuName: null });
  });

  it('finds none when nothing can be asked', () => {
    probe.mockImplementation(missing);
    expect(detectHardware().gpuDetected).toBe(false);
  });
});
