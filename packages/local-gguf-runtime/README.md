# @team-x/local-gguf-runtime

Runtime engine for Team-X's **Local & Networked GGUF Support** (v3.3.0).

This package owns the platform-facing machinery for running GGUF models
locally and against LAN endpoints:

- **GPU probe** — cross-platform detection (CUDA / ROCm / Vulkan / Metal / CPU)
  and backend ranking.
- **llama-server lifecycle** — spawn, ready-detection, OpenAI-compatible HTTP,
  graceful termination, failure triage.
- **LRU pool** — bounded concurrent model loading with auto-swap.
- **GGUF metadata parser** — arch, params, quant, context window, chat template,
  embedding/tool-capability detection.

The Hugging Face client and the benchmark runner are services of the desktop
app (`apps/desktop/src/main/services/local-gguf/`).

## Imports

```ts
import { createLruPool, probeGpu } from '@team-x/local-gguf-runtime';
```

The error types (`LocalGgufError`, `GpuBackend`) come from
`@team-x/shared-types`. `@team-x/local-gguf-runtime/gpu-probe/parsers` gives
the parsers alone, for callers that run the probe commands themselves.
