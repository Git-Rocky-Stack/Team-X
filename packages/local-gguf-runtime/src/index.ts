// Public exports for @team-x/local-gguf-runtime.
//
// The binary resolver, port allocator, auto-tune, llama-server lifecycle, GPU
// probe and ranking, LRU pool, GGUF metadata parser and library scanner, which
// the desktop app's local-model services put together. Error types live in
// `@team-x/shared-types`.

export * from './runtime/binary-resolver.js';
export * from './runtime/port-allocator.js';
export * from './runtime/auto-tune.js';
export * from './runtime/server-lifecycle.js';
export * from './gpu-probe/probe.js';
// Named rather than `export *` so the nvidia module's internals stay private
// and a future addition there cannot silently widen the package surface.
export { sampleNvidiaVramMb } from './gpu-probe/nvidia.js';
export * from './gpu-probe/ranking.js';
export * from './pool/lru-pool.js';
export * from './metadata/parser.js';
export * from './metadata/embedding-arches.js';
export * from './metadata/tool-capable-list.js';
export * from './library/split-gguf.js';
export * from './library/scanner.js';
export * from './library/folder-watcher.js';
export * from './library/resilience.js';
