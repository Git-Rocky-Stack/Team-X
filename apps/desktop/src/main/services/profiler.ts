/**
 * Hardware profiler — detects CPU, RAM, GPU capabilities.
 *
 * Runs once at startup and caches the result for the session. Used by
 * the strategy picker to auto-select between Hybrid/Always-On/Lean.
 *
 * `nvidia-smi` on Windows and Linux, then PowerShell or `lspci` for other
 * cards; `system_profiler` on macOS. Output is parsed by the GPU probe of
 * `@team-x/local-gguf-runtime` where it has a parser.
 *
 * Phase 3 — M19.
 */

import { execFileSync } from 'node:child_process';
import { cpus, platform, totalmem } from 'node:os';

import {
  parseNvidiaSmiCsv,
  parseSystemProfiler,
} from '@team-x/local-gguf-runtime/gpu-probe/parsers';
import type { HardwareProfile } from '@team-x/shared-types';

let cachedProfile: HardwareProfile | null = null;

/**
 * Detect hardware capabilities. Returns a cached result on subsequent
 * calls. Call `clearProfileCache()` to force re-detection (test-only).
 */
export function detectHardware(): HardwareProfile {
  if (cachedProfile) return cachedProfile;

  const cpuCores = cpus().length;
  const totalRamGb = Math.round((totalmem() / 1024 ** 3) * 10) / 10;
  const plat = platform();

  const gpu = detectGpu(plat, totalRamGb);

  cachedProfile = {
    cpuCores,
    totalRamGb,
    gpuDetected: gpu.detected,
    gpuName: gpu.name,
    gpuVramGb: gpu.vramGb,
    platform: plat,
  };
  return cachedProfile;
}

function detectGpu(plat: NodeJS.Platform, totalRamGb: number): GpuDetection {
  if (plat === 'win32') return detectNvidiaGpu() ?? detectWindowsGpu();
  if (plat === 'darwin') return detectDarwinGpu(totalRamGb);
  if (plat === 'linux') return detectNvidiaGpu() ?? detectLinuxGpu();
  return NO_GPU;
}

interface GpuDetection {
  detected: boolean;
  name: string | null;
  vramGb: number | null;
}

const NO_GPU: GpuDetection = { detected: false, name: null, vramGb: null };

/**
 * lspci names of virtual and BMC display adapters — the Linux counterpart of
 * the "Microsoft Basic Display Adapter" the Windows branch filters. Every VM
 * and most rack servers expose one of these, and none can run a model.
 */
const LINUX_NON_GPU_DISPLAY_ADAPTERS: readonly RegExp[] = [
  /\bqxl\b/i, // SPICE paravirtual (Red Hat QXL)
  /\bvirtio\b/i, // virtio-gpu
  /\bvmware svga\b/i,
  /\bvirtualbox\b/i,
  /\bcirrus logic\b/i, // QEMU's legacy emulated VGA
  /\baspeed\b/i, // server BMC
  /\bmatrox\b.*\bg200/i, // server BMC (G200e / G200eW / G200eR …)
  /\bhyper-v\b/i,
  /\bbochs\b/i,
  /\bqemu\b/i,
  /\b1234:1111\b/, // QEMU/Bochs std VGA when pci.ids has no name for it
];

function isNonGpuDisplayAdapter(name: string): boolean {
  return LINUX_NON_GPU_DISPLAY_ADAPTERS.some((pattern) => pattern.test(name));
}

/**
 * Fraction of unified memory Apple documents as addressable by the GPU on
 * Apple Silicon. `system_profiler` reports no VRAM line for these parts
 * (memory is shared), so reporting `null` would tell the strategy picker
 * "unknown" when the GPU can in fact address most of system RAM.
 */
const APPLE_UNIFIED_MEMORY_GPU_SHARE = 0.7;

/**
 * macOS GPU detection via `system_profiler SPDisplaysDataType`.
 *
 * Parsing is delegated to `parseSystemProfiler`, the same tested parser the
 * local-GGUF Metal probe uses — this path exists precisely because that
 * parser had no desktop consumer.
 */
function detectDarwinGpu(totalRamGb: number): GpuDetection {
  try {
    const output = execFileSync('system_profiler', ['SPDisplaysDataType'], {
      encoding: 'utf-8',
      timeout: 5000,
    });
    const device = parseSystemProfiler(output).devices[0];
    if (!device) return NO_GPU;

    return {
      detected: true,
      name: device.name,
      // Discrete cards report real VRAM; Apple Silicon reports 0 because
      // the pool is unified, so derive the GPU-addressable share instead.
      vramGb:
        device.vramMb > 0
          ? Math.round((device.vramMb / 1024) * 10) / 10
          : Math.round(totalRamGb * APPLE_UNIFIED_MEMORY_GPU_SHARE * 10) / 10,
    };
  } catch {
    return NO_GPU;
  }
}

/** `nvidia-smi` ships with the driver on Windows and Linux, and reports exact VRAM. */
function detectNvidiaGpu(): GpuDetection | null {
  try {
    const output = execFileSync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader'],
      { encoding: 'utf-8', timeout: 5000 },
    );
    const device = parseNvidiaSmiCsv(output).devices[0];
    if (!device) return null;
    return {
      detected: true,
      name: device.name,
      vramGb: Math.round((device.vramMb / 1024) * 10) / 10,
    };
  } catch {
    return null;
  }
}

/** Win32_VideoController counts VRAM in 32 bits, so from 4 GB up the figure is wrong. */
const ADAPTER_RAM_LIMIT = 4 * 1024 ** 3 - 1024 ** 2;

interface VideoController {
  Name: string | null;
  AdapterRAM: number | null;
}

/**
 * Any GPU Windows knows about. Asks through PowerShell because `wmic`, which
 * answered this before, is no longer part of Windows 11.
 */
function detectWindowsGpu(): GpuDetection {
  try {
    const output = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'ConvertTo-Json -Compress @(Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM)',
      ],
      { encoding: 'utf-8', timeout: 5000, windowsHide: true },
    );
    const [best] = (JSON.parse(output) as VideoController[])
      // Microsoft's own entries are the basic, remote and Hyper-V displays.
      .filter(({ Name }) => Name && !/^microsoft\b/i.test(Name))
      .sort((a, b) => (b.AdapterRAM ?? 0) - (a.AdapterRAM ?? 0));
    if (!best) return NO_GPU;
    const ram = best.AdapterRAM ?? 0;
    return {
      detected: true,
      name: best.Name,
      vramGb: ram > 0 && ram < ADAPTER_RAM_LIMIT ? Math.round((ram / 1024 ** 3) * 10) / 10 : null,
    };
  } catch {
    return NO_GPU;
  }
}

/** `lspci`: vendor-neutral, for AMD and Intel parts without a vendor tool. */
function detectLinuxGpu(): GpuDetection {
  try {
    const output = execFileSync('lspci', [], { encoding: 'utf-8', timeout: 5000 });
    for (const line of output.split('\n')) {
      // lspci class names for graphics parts. Anything else (audio,
      // bridges, NICs) must not be mistaken for a GPU.
      const match =
        /^\S+\s+(?:VGA compatible controller|3D controller|Display controller):\s*(.+)$/.exec(
          line.trim(),
        );
      const name = match?.[1]?.trim();
      // Keep scanning past a virtual/BMC adapter: a server's BMC VGA is
      // commonly listed ahead of the real accelerator.
      if (name && !isNonGpuDisplayAdapter(name)) {
        // lspci exposes no VRAM figure. `null` is the honest answer —
        // a fabricated number would be worse than "unknown".
        return { detected: true, name, vramGb: null };
      }
    }
  } catch {
    // Neither probe available.
  }

  return NO_GPU;
}

/** Clear the cached profile. **Test-only.** */
export function clearProfileCache(): void {
  cachedProfile = null;
}
