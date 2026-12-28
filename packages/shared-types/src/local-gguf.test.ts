import { describe, expect, it } from 'vitest';

import type {
  AdvancedParams,
  GpuBackend,
  GpuInventory,
  LocalGgufError,
  LocalGgufRuntimeSettings,
  LocalModel,
  ModelStatus,
  RemoteEndpoint,
  SourceType,
  WatchFolder,
} from './local-gguf.js';

describe('LocalGgufError kind exhaustiveness', () => {
  // Compile-time exhaustiveness check — if a new variant is added to
  // LocalGgufError, this switch fails TypeScript compilation unless the new
  // variant is added here. The runtime assertion is incidental.
  it('every kind has a discriminator case', () => {
    function exhaustive(e: LocalGgufError): string {
      switch (e.kind) {
        case 'binary-not-found':
          return e.path;
        case 'binary-unsupported':
          return e.osVersion;
        case 'gpu-probe-failed':
          return e.reason;
        case 'oom-predicted':
          return `${e.requiredMb}/${e.availableMb}`;
        case 'oom-runtime':
          return e.lastStderr;
        case 'gguf-parse-failed':
          return e.reason;
        case 'gguf-corrupt':
          return e.path;
        case 'server-spawn-failed':
          return e.stderr;
        case 'server-crashed':
          return e.stderr;
        case 'port-exhausted':
          return 'port-exhausted';
        case 'source-unreachable':
          return e.path;
        case 'hf-download-failed':
          return e.repo;
        case 'hf-rate-limited':
          return String(e.retryAfterS);
        case 'endpoint-unreachable':
          return e.url;
        case 'endpoint-auth-failed':
          return e.url;
        case 'pool-full':
          return `${e.current}/${e.max}`;
        case 'context-too-large':
          return `${e.requested}/${e.max}`;
        default: {
          const _never: never = e;
          return _never;
        }
      }
    }
    expect(exhaustive({ kind: 'port-exhausted' })).toBe('port-exhausted');
  });
});

describe('GpuBackend type', () => {
  it('accepts the five backend values', () => {
    const backends: GpuBackend[] = ['cuda', 'rocm', 'vulkan', 'metal', 'cpu'];
    expect(backends).toHaveLength(5);
  });
});

describe('SourceType type', () => {
  it('accepts the three source-type values', () => {
    const sources: SourceType[] = ['file', 'folder-entry', 'remote-endpoint'];
    expect(sources).toHaveLength(3);
  });
});

describe('ModelStatus type', () => {
  it('accepts the six status values', () => {
    const statuses: ModelStatus[] = [
      'cold',
      'loading',
      'loaded',
      'error',
      'unreachable',
      'missing',
    ];
    expect(statuses).toHaveLength(6);
  });
});

describe('LocalModel shape', () => {
  it('accepts a fully-populated file-sourced model', () => {
    const m: LocalModel = {
      id: 'uuid-1',
      displayName: 'Llama-3.1-8B-Q4_K_M',
      sourceType: 'file',
      sourcePath: '/models/llama-3.1-8b.gguf',
      endpointId: null,
      ggufArch: 'llama',
      ggufParamsB: 8.0,
      ggufQuant: 'Q4_K_M',
      ggufContextMax: 131072,
      ggufSizeBytes: 4_900_000_000,
      ggufSha256: 'abc',
      ggufChatTemplate: '<|begin_of_text|>...',
      isEmbeddingModel: false,
      isToolCapable: false,
      hfRepoId: 'TheBloke/Meta-Llama-3.1-8B-Instruct-GGUF',
      hfFilename: 'Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf',
      license: 'Llama 3.1 Community License',
      chatTemplateOverride: null,
      systemPromptOverride: null,
      status: 'cold',
      statusDetail: null,
      lastUsedAt: null,
      createdAt: 1716750000000,
      updatedAt: 1716750000000,
    };
    expect(m.id).toBe('uuid-1');
  });

  it('accepts a remote-endpoint-sourced model', () => {
    const m: LocalModel = {
      id: 'uuid-2',
      displayName: 'Remote LM Studio',
      sourceType: 'remote-endpoint',
      sourcePath: null,
      endpointId: 'ep-1',
      ggufArch: null,
      ggufParamsB: null,
      ggufQuant: null,
      ggufContextMax: null,
      ggufSizeBytes: null,
      ggufSha256: null,
      ggufChatTemplate: null,
      isEmbeddingModel: false,
      isToolCapable: false,
      hfRepoId: null,
      hfFilename: null,
      license: null,
      chatTemplateOverride: null,
      systemPromptOverride: null,
      status: 'cold',
      statusDetail: null,
      lastUsedAt: null,
      createdAt: 1716750000000,
      updatedAt: 1716750000000,
    };
    expect(m.endpointId).toBe('ep-1');
  });
});

describe('GpuInventory shape', () => {
  it('accepts a fully populated NVIDIA inventory with S2 device extensions', () => {
    const inv: GpuInventory = {
      detectedAt: 1716750000000,
      cuda: {
        available: true,
        devices: [
          {
            name: 'NVIDIA GeForce GTX TITAN X',
            vramMb: 12288,
            backend: 'cuda',
            computeCap: '5.2',
            uuid: 'GPU-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
          },
        ],
        driverVersion: '582.28',
        cudaVersion: '13.0',
      },
      rocm: { available: false, devices: [] },
      vulkan: {
        available: true,
        devices: [
          {
            name: 'NVIDIA GeForce GTX TITAN X',
            vramMb: 12288,
            backend: 'vulkan',
            vendorId: '0x10de',
            deviceId: '0x17c2',
            deviceType: 'PHYSICAL_DEVICE_TYPE_DISCRETE_GPU',
            apiVersion: '1.4.312',
          },
        ],
      },
      metal: { available: false, devices: [] },
      cpu: { cores: 24, ramMb: 65536 },
    };
    expect(inv.cuda.devices[0]?.vramMb).toBe(12288);
    expect(inv.cuda.devices[0]?.computeCap).toBe('5.2');
    expect(inv.vulkan.devices[0]?.vendorId).toBe('0x10de');
  });
});

describe('LocalGgufRuntimeSettings shape', () => {
  it('accepts a default settings record', () => {
    const s: LocalGgufRuntimeSettings = {
      activeBackend: 'cpu',
      activeBackendIsAutoDetected: true,
      autoFallbackReason: null,
      maxConcurrentLocalModels: 1,
      defaultLibraryFolder: null,
      embeddingModelId: null,
      hfTokenKeyRef: null,
      llamaBinariesVersion: 'b9371',
    };
    expect(s.maxConcurrentLocalModels).toBe(1);
  });
});

describe('AdvancedParams shape (all-null = use auto-tune)', () => {
  it('accepts an all-null params record', () => {
    const p: AdvancedParams = {
      modelId: 'uuid-1',
      nCtx: null,
      nGpuLayers: null,
      nBatch: null,
      nThreads: null,
      temperature: null,
      topP: null,
      topK: null,
      repeatPenalty: null,
      mmap: null,
      mlock: null,
      flashAttention: null,
      updatedAt: 1716750000000,
    };
    expect(p.modelId).toBe('uuid-1');
  });
});

describe('RemoteEndpoint shape', () => {
  it('accepts a Local-tier endpoint', () => {
    const e: RemoteEndpoint = {
      id: 'ep-1',
      name: 'LM Studio on bench',
      baseUrl: 'http://192.168.1.50:1234',
      authHeaderKeyRef: null,
      privacyTier: 'Local',
      status: 'unknown',
      lastCheckedAt: null,
      lastError: null,
      createdAt: 1716750000000,
      updatedAt: 1716750000000,
    };
    expect(e.privacyTier).toBe('Local');
  });
});

describe('WatchFolder shape', () => {
  it('accepts a UNC-path watched folder', () => {
    const w: WatchFolder = {
      id: 'wf-1',
      path: '\\\\NAS-01\\models\\meta',
      recursive: true,
      status: 'unknown',
      lastScanAt: null,
      lastScanError: null,
      createdAt: 1716750000000,
      updatedAt: 1716750000000,
    };
    expect(w.path.startsWith('\\\\')).toBe(true);
  });
});
