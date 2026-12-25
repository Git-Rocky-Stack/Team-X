// packages/local-gguf-runtime/src/gpu-probe/nvidia.test.ts
import { describe, expect, it } from 'vitest';
import {
  type ProbeNvidiaDeps,
  parseNvidiaMemoryUsed,
  parseNvidiaSmiCsv,
  probeNvidia,
  sampleNvidiaVramMb,
} from './nvidia';

describe('parseNvidiaSmiCsv', () => {
  it('parses a single-GPU CSV line', () => {
    const raw = 'NVIDIA GeForce RTX 4090, 24564 MiB, 555.42, 8.9';
    const out = parseNvidiaSmiCsv(raw);
    expect(out).toEqual({
      devices: [{ name: 'NVIDIA GeForce RTX 4090', vramMb: 24564, backend: 'cuda' }],
      driverVersion: '555.42',
      cudaVersion: undefined,
    });
  });

  it('parses multiple GPUs', () => {
    const raw = [
      'NVIDIA GeForce RTX 4090, 24564 MiB, 555.42, 8.9',
      'NVIDIA GeForce RTX 3090, 24576 MiB, 555.42, 8.6',
    ].join('\n');
    const out = parseNvidiaSmiCsv(raw);
    expect(out.devices).toHaveLength(2);
    expect(out.devices[1]?.name).toBe('NVIDIA GeForce RTX 3090');
  });

  it('returns empty devices on empty input', () => {
    const out = parseNvidiaSmiCsv('');
    expect(out.devices).toHaveLength(0);
  });

  it('tolerates extra whitespace', () => {
    const raw = '  NVIDIA RTX A6000  ,  49152 MiB  ,  535.86  ,  8.6  ';
    const out = parseNvidiaSmiCsv(raw);
    expect(out.devices[0]?.vramMb).toBe(49152);
    expect(out.devices[0]?.name).toBe('NVIDIA RTX A6000');
  });

  it('parses the real dual-TITAN S2 fixture format', () => {
    const raw = [
      'NVIDIA GeForce GTX TITAN X, 12288 MiB, 582.28, 5.2',
      'NVIDIA GeForce GTX TITAN X, 12288 MiB, 582.28, 5.2',
    ].join('\n');
    const out = parseNvidiaSmiCsv(raw);
    expect(out.devices).toHaveLength(2);
    expect(out.devices[0]?.vramMb).toBe(12288);
    expect(out.devices[0]?.backend).toBe('cuda');
    expect(out.driverVersion).toBe('582.28');
  });

  it('handles CRLF line endings (nvidia-smi on Windows — the primary target)', () => {
    const raw = ['NVIDIA GeForce GTX TITAN X, 12288 MiB, 582.28, 5.2', ''].join('\r\n');
    const out = parseNvidiaSmiCsv(raw);
    expect(out.devices).toHaveLength(1);
    expect(out.devices[0]?.vramMb).toBe(12288);
    expect(out.driverVersion).toBe('582.28');
  });
});

describe('probeNvidia', () => {
  it('returns available=true with parsed devices when nvidia-smi succeeds', async () => {
    const deps: ProbeNvidiaDeps = {
      runCommand: async () => ({
        stdout: 'NVIDIA RTX 4090, 24564 MiB, 555.42, 8.9',
        stderr: '',
        exitCode: 0,
      }),
      timeoutMs: 3000,
    };
    const result = await probeNvidia(deps);
    expect(result.available).toBe(true);
    expect(result.devices[0]?.vramMb).toBe(24564);
    expect(result.driverVersion).toBe('555.42');
  });

  it('returns available=false when nvidia-smi exits non-zero', async () => {
    const deps: ProbeNvidiaDeps = {
      runCommand: async () => ({ stdout: '', stderr: 'nvidia-smi not found', exitCode: 127 }),
      timeoutMs: 3000,
    };
    const result = await probeNvidia(deps);
    expect(result.available).toBe(false);
    expect(result.devices).toHaveLength(0);
  });

  it('returns available=false when the command times out', async () => {
    const deps: ProbeNvidiaDeps = {
      runCommand: async () => {
        throw new Error('Command timed out');
      },
      timeoutMs: 3000,
    };
    const result = await probeNvidia(deps);
    expect(result.available).toBe(false);
  });
});

describe('parseNvidiaMemoryUsed', () => {
  it('reads the used-memory figure for a single GPU', () => {
    expect(parseNvidiaMemoryUsed('5312')).toBe(5312);
  });

  it('sums across GPUs, because a model can be split over several', () => {
    expect(parseNvidiaMemoryUsed('5312\n4100')).toBe(9412);
  });

  it('tolerates the unit suffix when nounits is not in effect', () => {
    expect(parseNvidiaMemoryUsed('5312 MiB\n4100 MiB')).toBe(9412);
  });

  it('tolerates blank lines and surrounding whitespace', () => {
    expect(parseNvidiaMemoryUsed('\n  5312  \n\n  4100 \n')).toBe(9412);
  });

  it('returns null for empty output rather than reporting zero bytes in use', () => {
    // Zero would be a measurement; null is the truth when nothing was read.
    expect(parseNvidiaMemoryUsed('')).toBeNull();
  });

  it('returns null when no line is a number', () => {
    expect(parseNvidiaMemoryUsed('N/A\n[Not Supported]')).toBeNull();
  });

  it('ignores unparseable lines but keeps the ones that are numbers', () => {
    expect(parseNvidiaMemoryUsed('5312\n[Not Supported]')).toBe(5312);
  });
});

describe('sampleNvidiaVramMb', () => {
  it('queries nvidia-smi for used memory in plain megabytes', async () => {
    const calls: Array<{ cmd: string; args: string[] }> = [];
    const deps: ProbeNvidiaDeps = {
      runCommand: async (cmd, args) => {
        calls.push({ cmd, args });
        return { stdout: '5312', stderr: '', exitCode: 0 };
      },
      timeoutMs: 3000,
    };

    await expect(sampleNvidiaVramMb(deps)).resolves.toBe(5312);
    expect(calls[0]?.cmd).toBe('nvidia-smi');
    expect(calls[0]?.args).toContain('--query-gpu=memory.used');
    expect(calls[0]?.args).toContain('--format=csv,noheader,nounits');
  });

  it('returns null on a non-zero exit code', async () => {
    const deps: ProbeNvidiaDeps = {
      runCommand: async () => ({ stdout: '', stderr: 'not found', exitCode: 127 }),
      timeoutMs: 3000,
    };
    await expect(sampleNvidiaVramMb(deps)).resolves.toBeNull();
  });

  it('returns null when nvidia-smi is absent, rather than throwing into the caller', async () => {
    // The benchmark run must survive a machine with no NVIDIA tooling.
    const deps: ProbeNvidiaDeps = {
      runCommand: async () => {
        throw new Error('spawn nvidia-smi ENOENT');
      },
      timeoutMs: 3000,
    };
    await expect(sampleNvidiaVramMb(deps)).resolves.toBeNull();
  });
});
