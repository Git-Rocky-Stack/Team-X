// packages/local-gguf-runtime/src/gpu-probe/metal.ts
import type { GpuDevice } from '@team-x/shared-types';
import { probeCpu } from './cpu';

export interface SystemProfilerParseResult {
  devices: GpuDevice[];
}

export interface ProbeMetalDeps {
  runCommand: (
    cmd: string,
    args: string[],
  ) => Promise<{ stdout: string; stderr: string; exitCode: number }>;
  timeoutMs: number;
  /**
   * The operating system platform string (e.g. process.platform).
   * Injected as a dep so tests can exercise the non-darwin guard
   * without any real shell-out or platform detection.
   */
  platform: string;
  /** Installed memory; defaults to this machine's. */
  totalRamMb?: number;
}

export interface MetalProbeResult {
  available: boolean;
  devices: GpuDevice[];
}

/** Share of unified memory macOS lets the GPU use (Apple's guideline is 70 to 75%). */
const UNIFIED_MEMORY_GPU_SHARE = 0.7;

/** Reads `VRAM (Total): 8 GB` or `VRAM (Dynamic, Max): 1536 MB`; 0 when there is no such line. */
function reportedVramMb(chunk: string): number {
  const match = /^[ \t]*VRAM \([^)]*\):[ \t]*(\d+)[ \t]*(GB|MB)/m.exec(chunk);
  if (!match) return 0;
  return Number(match[1]) * (match[2] === 'GB' ? 1024 : 1);
}

/**
 * Parse `system_profiler SPDisplaysDataType` output into Metal GPU devices.
 *
 * system_profiler emits indented sections per display/GPU adapter.
 * Each GPU section contains:
 *   - `Chipset Model:` — the GPU's marketing name
 *   - `Type: GPU`     — distinguishes GPU adapters from displays (Type: Display)
 *   - `Metal Support:` — e.g. "Metal 3"; gates shader-bundle compatibility
 *
 * VRAM note: Apple Silicon has unified memory, so its output has no VRAM line
 * and the parser gives 0; `probeMetal` fills in the share the GPU may use.
 */
export function parseSystemProfiler(raw: string): SystemProfilerParseResult {
  const devices: GpuDevice[] = [];
  if (!raw.trim()) return { devices };

  // Strategy: split the raw text on `Chipset Model:` lines — each split chunk
  // corresponds to one adapter entry. The text before the first `Chipset Model:`
  // is the header (sliced off). Within each chunk we look for `Type:` and
  // `Metal Support:` on subsequent lines before the next adapter entry.
  const chunks = raw.split(/^[ \t]*Chipset Model:[ \t]+/m);
  // chunks[0] is the preamble ("Graphics/Displays:" header etc.)
  for (const chunk of chunks.slice(1)) {
    // First non-empty line of the chunk is the chipset name (up to newline)
    const nameEnd = chunk.indexOf('\n');
    const chipsetModel = nameEnd >= 0 ? chunk.slice(0, nameEnd).trim() : chunk.trim();
    if (!chipsetModel) continue;

    // Within this chunk, find `Type:` and `Metal Support:` key-value lines
    const typeMatch = /^[ \t]*Type:[ \t]*(\S.*)$/m.exec(chunk);
    if (!typeMatch) continue;
    const typeValue = typeMatch[1]?.trim();
    if (typeValue !== 'GPU') continue;

    const metalMatch = /^[ \t]*Metal Support:[ \t]*(\S.*)$/m.exec(chunk);
    const metalSupport = metalMatch?.[1]?.trim();

    // `Total Number of Cores:` is the GPU core count (not CPU cores — those
    // live in the Hardware: block). It drives the Metal n_gpu_layers heuristic.
    const coresMatch = /^[ \t]*Total Number of Cores:[ \t]*(\d+)/m.exec(chunk);
    const coreCountStr = coresMatch?.[1];
    const coreCount = coreCountStr !== undefined ? Number.parseInt(coreCountStr, 10) : undefined;

    const device: GpuDevice = {
      name: chipsetModel,
      vramMb: reportedVramMb(chunk),
      backend: 'metal',
      ...(metalSupport !== undefined ? { metalSupport } : {}),
      ...(coreCount !== undefined ? { coreCount } : {}),
    };
    devices.push(device);
  }

  return { devices };
}

export async function probeMetal(deps: ProbeMetalDeps): Promise<MetalProbeResult> {
  // Metal is macOS-only; skip entirely on other platforms
  if (deps.platform !== 'darwin') {
    return { available: false, devices: [] };
  }

  try {
    const result = await deps.runCommand('system_profiler', ['SPDisplaysDataType']);
    if (result.exitCode !== 0) {
      return { available: false, devices: [] };
    }
    const totalRamMb = deps.totalRamMb ?? probeCpu().ramMb;
    const unifiedMb = Math.floor(totalRamMb * UNIFIED_MEMORY_GPU_SHARE);
    const devices = parseSystemProfiler(result.stdout).devices.map((d) =>
      d.vramMb > 0 ? d : { ...d, vramMb: unifiedMb },
    );
    return { available: devices.length > 0, devices };
  } catch {
    return { available: false, devices: [] };
  }
}
