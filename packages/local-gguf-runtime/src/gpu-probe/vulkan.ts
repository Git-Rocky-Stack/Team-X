// packages/local-gguf-runtime/src/gpu-probe/vulkan.ts
import type { GpuDevice } from '@team-x/shared-types';

export interface VulkaninfoParseResult {
  devices: GpuDevice[];
}

export interface ProbeVulkanDeps {
  runCommand: (
    cmd: string,
    args: string[],
  ) => Promise<{ stdout: string; stderr: string; exitCode: number }>;
  timeoutMs: number;
}

export interface VulkanProbeResult {
  available: boolean;
  devices: GpuDevice[];
}

/** Software-renderer filter: drop adapters that are pure software emulation. */
const SOFTWARE_RENDERER_RE = /llvmpipe|swiftshader|software/i;

const INTEGRATED_GPU = 'PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU';
const MEMORY_HEAP_RE =
  /memoryHeaps\[\d+\]:\s*size\s*=\s*(\d+)\b([\s\S]*?)(?=memoryHeaps\[|memoryTypes|$)/g;

/**
 * Memory the GPU can hold a model in, counted as llama.cpp's Vulkan backend
 * counts it: device-local heaps, or every heap on an integrated GPU.
 */
function gpuMemoryMb(block: string, isIntegrated: boolean): number {
  let bytes = 0;
  for (const [, size, flags] of block.matchAll(MEMORY_HEAP_RE)) {
    const usable = isIntegrated || flags?.includes('MEMORY_HEAP_DEVICE_LOCAL_BIT');
    if (usable) bytes += Number(size);
  }
  return Math.floor(bytes / (1024 * 1024));
}

/** llama.cpp uses an integrated GPU only when there is no discrete one. */
function dropUnusedSharedMemory(devices: GpuDevice[]): GpuDevice[] {
  const hasDiscrete = devices.some((d) => d.deviceType !== INTEGRATED_GPU);
  if (!hasDiscrete) return devices;
  return devices.map((d) => (d.deviceType === INTEGRATED_GPU ? { ...d, vramMb: 0 } : d));
}

/**
 * Parse `vulkaninfo` output, full or `--summary`, into GPU devices.
 *
 * vulkaninfo emits `GPUn:` block headers (e.g. `GPU0:`, `GPU1:`) followed by
 * tab-indented key = value pairs. We:
 *  1. Split on `GPU\d+:` section headers.
 *  2. Extract `deviceName`, `deviceType`, `vendorID`, `deviceID`,
 *     `driverInfo`, `apiVersion`, `deviceUUID` from each block.
 *  3. Filter out software renderers (llvmpipe, SwiftShader) by name.
 *  4. Set backend `'vulkan'` on every kept device.
 *  5. Read `vramMb` from the memory heaps. The summary has none, so it gives 0.
 */
export function parseVulkaninfo(raw: string): VulkaninfoParseResult {
  // Split on GPU section headers — each chunk is one adapter block.
  const gpuBlocks = raw.split(/^GPU\d+:\s*$/m).slice(1);

  const devices: GpuDevice[] = [];

  for (const block of gpuBlocks) {
    const get = (key: string): string | undefined => {
      const match = new RegExp(`^\\s*${key}\\s*=\\s*(.+)$`, 'm').exec(block);
      return match?.[1]?.trim();
    };

    const deviceName = get('deviceName');
    if (!deviceName) continue;

    // Filter software renderers
    if (SOFTWARE_RENDERER_RE.test(deviceName)) continue;

    const deviceType = get('deviceType');
    const vendorId = get('vendorID');
    const deviceId = get('deviceID');
    const driverInfo = get('driverInfo');
    const apiVersion = get('apiVersion');
    const uuid = get('deviceUUID');

    const device: GpuDevice = {
      name: deviceName,
      vramMb: gpuMemoryMb(block, deviceType === INTEGRATED_GPU),
      backend: 'vulkan',
      ...(deviceType !== undefined ? { deviceType } : {}),
      ...(vendorId !== undefined ? { vendorId } : {}),
      ...(deviceId !== undefined ? { deviceId } : {}),
      ...(driverInfo !== undefined ? { driverInfo } : {}),
      ...(apiVersion !== undefined ? { apiVersion } : {}),
      ...(uuid !== undefined ? { uuid } : {}),
    };
    devices.push(device);
  }

  return { devices: dropUnusedSharedMemory(devices) };
}

async function runVulkaninfo(deps: ProbeVulkanDeps, args: string[]): Promise<GpuDevice[]> {
  try {
    const result = await deps.runCommand('vulkaninfo', args);
    return result.exitCode === 0 ? parseVulkaninfo(result.stdout).devices : [];
  } catch {
    return [];
  }
}

export async function probeVulkan(deps: ProbeVulkanDeps): Promise<VulkanProbeResult> {
  // Only the full report lists memory; the summary still finds the GPUs when it fails.
  const [full, summary] = await Promise.all([
    runVulkaninfo(deps, []),
    runVulkaninfo(deps, ['--summary']),
  ]);
  const devices = full.length > 0 ? full : summary;
  return { available: devices.length > 0, devices };
}
