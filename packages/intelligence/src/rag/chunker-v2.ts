/**
 * Semantic Chunker - Document-Aware Text Chunking
 *
 * Improvements over original chunker:
 * - Markdown structure awareness (code blocks, lists, headers)
 * - Adaptive overlap based on content density
 * - Variable chunk sizes by content type
 * - Sentence and paragraph boundary detection
 * - Code block preservation
 *
 * Phase 5 — M29 (Priority 2 enhancement).
 */

import {
  type ChunkBoundary,
  type ContentType,
  calculateContentDensity,
  detectBoundaries,
  detectContentType,
} from './chunk-boundaries.js';
import { splitToMaxChars } from './chunker.js';

/**
 * Enhanced chunking options.
 */
export interface SemanticChunkOptions {
  /** Maximum tokens per chunk (default: 512) */
  maxTokens?: number;

  /** Overlap tokens (default: 64) */
  overlapTokens?: number;

  /** Minimum chunk size in tokens (default: 50) */
  minChunkTokens?: number;

  /** Maximum chunk size in tokens (hard limit, default: 2048) */
  maxChunkTokens?: number;

  /** Preserve document structure (default: true) */
  preserveStructure?: boolean;

  /** Content type for adaptive sizing */
  contentType?: ContentType;

  /** Adaptive overlap based on content density (default: true) */
  adaptiveOverlap?: boolean;

  /** Overlap multiplier for dense content (default: 1.5) */
  denseOverlapMultiplier?: number;

  /** Respect code blocks (don't split them) */
  preserveCodeBlocks?: boolean;

  /** Respect list item boundaries */
  preserveListItems?: boolean;
}

/**
 * Chunk result with metadata.
 */
export interface Chunk {
  /** Chunk content */
  content: string;

  /** Token count (estimated or actual) */
  tokens: number;

  /** Chunk boundaries detected */
  boundaries: ChunkBoundary[];

  /** Chunk index */
  index: number;

  /**
   * Start of the chunk in the original text. `content` is exactly
   * `text.slice(startPos, endPos)`, so a chunk can be traced back to (and
   * highlighted in) its source.
   */
  startPos: number;

  /** End (exclusive) of the chunk in the original text. */
  endPos: number;

  /** Chunk metadata */
  metadata: {
    contentType: ContentType;
    hasCode: boolean;
    hasList: boolean;
    hasTable: boolean;
    hasHeading: boolean;
    averageWordLength?: number;
  };
}

/**
 * Token counter interface.
 */
export interface TokenCounter {
  count(text: string): number;
  countBatch(texts: string[]): number[];
}

const CHARS_PER_TOKEN = 4;

/** Estimates tokens from the length of the text, at four characters each. */
export function createTokenCounter(): TokenCounter {
  const count = (text: string) => Math.max(1, Math.ceil(text.length / CHARS_PER_TOKEN));
  return { count, countBatch: (texts) => texts.map(count) };
}

/**
 * Semantic chunking with document structure awareness.
 */
export async function semanticChunk(
  text: string,
  options: SemanticChunkOptions = {},
): Promise<Chunk[]> {
  const chunks = await semanticChunkByStructure(text, options);
  return capChunkSize(chunks, {
    maxTokens: options.maxTokens ?? 512,
    overlapTokens: options.overlapTokens ?? 64,
    maxChunkTokens: options.maxChunkTokens ?? 2048,
  });
}

/**
 * Enforce `maxChunkTokens` as a hard ceiling. Structure-preserving chunking
 * keeps a segment whole — a code fence, a paragraph, a file with no blank
 * lines, minified JSON — however long it is, so a document without
 * boundaries used to come back as one chunk of any size, which the embedding
 * provider rejects or truncates. An oversized chunk is re-split with the
 * fixed window at `maxTokens`; everything within the ceiling is untouched.
 */
function capChunkSize(
  chunks: Chunk[],
  limits: { maxTokens: number; overlapTokens: number; maxChunkTokens: number },
): Chunk[] {
  const maxChunkChars = limits.maxChunkTokens * CHARS_PER_TOKEN;
  if (chunks.every((c) => c.content.length <= maxChunkChars)) return chunks;
  const windowChars = Math.min(limits.maxTokens, limits.maxChunkTokens) * CHARS_PER_TOKEN;
  const out: Chunk[] = [];
  for (const chunk of chunks) {
    if (chunk.content.length <= maxChunkChars) {
      out.push({ ...chunk, index: out.length });
      continue;
    }
    let cursor = 0;
    for (const piece of splitToMaxChars(
      chunk.content,
      windowChars,
      limits.overlapTokens * CHARS_PER_TOKEN,
    )) {
      const at = chunk.content.indexOf(piece, cursor);
      const offset = at === -1 ? cursor : at;
      cursor = offset + 1;
      out.push({
        ...chunk,
        content: piece,
        tokens: Math.max(1, Math.ceil(piece.length / CHARS_PER_TOKEN)),
        index: out.length,
        startPos: chunk.startPos + offset,
        endPos: Math.min(chunk.endPos, chunk.startPos + offset + piece.length),
      });
    }
  }
  return out;
}

/** `text.slice(start, end)` with surrounding whitespace removed, and its exact bounds. */
function trimmedSpan(
  text: string,
  start: number,
  end: number,
): { content: string; start: number; end: number } {
  let s = start;
  let e = end;
  while (s < e && /\s/.test(text[s] ?? '')) s++;
  while (e > s && /\s/.test(text[e - 1] ?? '')) e--;
  return { content: text.slice(s, e), start: s, end: e };
}

async function semanticChunkByStructure(
  text: string,
  options: SemanticChunkOptions,
): Promise<Chunk[]> {
  const opts: Required<SemanticChunkOptions> = {
    maxTokens: 512,
    overlapTokens: 64,
    minChunkTokens: 50,
    maxChunkTokens: 2048,
    preserveStructure: true,
    contentType: detectContentType(text),
    adaptiveOverlap: true,
    denseOverlapMultiplier: 1.5,
    preserveCodeBlocks: true,
    preserveListItems: true,
    ...options,
  };

  const counter = createTokenCounter();

  // Detect boundaries if preserving structure
  const boundaries = opts.preserveStructure ? detectBoundaries(text, opts.contentType) : [];

  // Calculate content density for adaptive overlap
  const density = calculateContentDensity(text);
  const adaptiveOverlap = opts.adaptiveOverlap
    ? Math.floor(opts.overlapTokens * (1 + density.density * (opts.denseOverlapMultiplier - 1)))
    : opts.overlapTokens;

  const maxChars = opts.maxTokens * 4; // Fallback char estimation
  const overlapChars = adaptiveOverlap * 4;

  // Special handling for code content
  if (opts.contentType === 'code' || opts.contentType === 'data') {
    return chunkCodeOrData(text, opts, counter);
  }

  // Special handling for markdown with code blocks
  if (opts.contentType === 'markdown' && opts.preserveCodeBlocks) {
    return chunkMarkdownWithCodeBlocks(text, opts, counter, boundaries);
  }

  // General semantic chunking for prose. Segments are contiguous slices of
  // `text`, so a chunk is the exact source span from its first segment to
  // its last; positions and content agree by construction.
  const chunks: Chunk[] = [];
  let chunkIndex = 0;

  const segments = splitByBoundaries(text, boundaries);

  let current: Array<{ start: number; end: number }> = [];
  let currentLength = 0;

  const spanOf = (parts: Array<{ start: number; end: number }>) =>
    trimmedSpan(text, parts[0]?.start ?? 0, parts[parts.length - 1]?.end ?? 0);

  for (const segment of segments) {
    const segmentLength = segment.end - segment.start;

    // Check if adding this segment would exceed max chunk size
    if (currentLength + segmentLength > maxChars && current.length > 0) {
      const span = spanOf(current);
      const tokens = counter.count(span.content);

      if (tokens >= opts.minChunkTokens) {
        if (span.content.length > 0) {
          chunks.push({
            content: span.content,
            tokens,
            boundaries: segment.boundaries,
            index: chunkIndex++,
            startPos: span.start,
            endPos: span.end,
            metadata: {
              contentType: opts.contentType,
              hasCode: false,
              hasList: false,
              hasTable: false,
              hasHeading: false,
            },
          });
        }

        // Carry trailing segments forward as overlap for the next chunk.
        const overlap: Array<{ start: number; end: number }> = [];
        let overlapLength = 0;
        for (let i = current.length - 1; i >= 0; i--) {
          const part = current[i];
          if (part === undefined) continue;
          const partLength = part.end - part.start;
          if (overlapLength + partLength > overlapChars) break;
          overlap.unshift(part);
          overlapLength += partLength;
        }

        current = overlap;
        currentLength = overlapLength;
      }
    }

    current.push({ start: segment.start, end: segment.end });
    currentLength += segmentLength;
  }

  // Flush whatever remains.
  //
  // `minChunkTokens` is a MERGE threshold, not a discard threshold. Gating
  // this branch on `tokens >= minChunkTokens` with no fallback silently threw
  // away every document shorter than the minimum (~200 chars at the default
  // of 50 tokens) and every short trailing fragment of a longer one — the
  // caller saw an empty chunk list and indexed nothing, with no error. Short
  // tickets, chat messages and notes are exactly the content a workspace
  // indexes most, so the loss was both large and invisible.
  if (current.length > 0) {
    const span = spanOf(current);
    if (span.content.length > 0) {
      const tokens = counter.count(span.content);
      const previous = chunks[chunks.length - 1];

      if (tokens >= opts.minChunkTokens || previous === undefined) {
        // Either it stands on its own, or it is the whole document — an
        // undersized document still has to be indexed.
        chunks.push({
          content: span.content,
          tokens,
          boundaries: [],
          index: chunkIndex++,
          startPos: span.start,
          endPos: span.end,
          metadata: {
            contentType: opts.contentType,
            hasCode: false,
            hasList: false,
            hasTable: false,
            hasHeading: false,
          },
        });
      } else {
        // Undersized tail with a predecessor: extend it so the text survives.
        const merged = trimmedSpan(text, previous.startPos, span.end);
        previous.content = merged.content;
        previous.tokens = counter.count(merged.content);
        previous.endPos = merged.end;
      }
    }
  }

  return chunks;
}

/**
 * Split text by detected boundaries.
 */
function splitByBoundaries(
  text: string,
  boundaries: ChunkBoundary[],
): Array<{ start: number; end: number; boundaries: ChunkBoundary[] }> {
  if (boundaries.length === 0) {
    return [{ start: 0, end: text.length, boundaries: [] }];
  }

  const segments: Array<{ start: number; end: number; boundaries: ChunkBoundary[] }> = [];
  let lastPos = 0;

  for (const boundary of boundaries) {
    if (boundary.position > lastPos) {
      segments.push({ start: lastPos, end: boundary.position, boundaries: [boundary] });
    }
    lastPos = Math.max(lastPos, boundary.position);
  }

  // Add final segment
  if (lastPos < text.length) {
    segments.push({ start: lastPos, end: text.length, boundaries: [] });
  }

  return segments;
}

/**
 * Specialized chunking for code or data.
 * Preserves line-based structure.
 */
function chunkCodeOrData(
  text: string,
  options: Required<SemanticChunkOptions>,
  counter: TokenCounter,
): Chunk[] {
  const chunks: Chunk[] = [];
  const lines = text.split('\n');
  // Offset of each line in `text`, so a window is an exact source span.
  const lineStarts: number[] = [];
  for (let i = 0, at = 0; i < lines.length; i++) {
    lineStarts.push(at);
    at += (lines[i]?.length ?? 0) + 1;
  }
  const lineEnd = (i: number) => (lineStarts[i] ?? 0) + (lines[i]?.length ?? 0);

  const maxLines = Math.ceil(options.maxTokens / 10); // Rough line count
  // Overlap must leave at least one fresh line per window, or the buffer
  // never shrinks below `maxLines` and every later window keeps growing.
  const overlapLines = Math.max(0, Math.min(Math.ceil(options.overlapTokens / 10), maxLines - 1));

  // The window is lines [first, i]. Leading lines carried over as overlap
  // from the previous chunk are already emitted, so a merge extends the
  // previous chunk only past what it already covers.
  let first = 0;
  let chunkIndex = 0;

  for (let i = 0; i < lines.length; i++) {
    if (i - first + 1 >= maxLines || i === lines.length - 1) {
      const span = trimmedSpan(text, lineStarts[first] ?? 0, lineEnd(i));
      const previous = chunks[chunks.length - 1];

      // Same merge-or-keep rule as the prose flush in `semanticChunk`:
      // `minChunkTokens` is a merge threshold, not a discard threshold.
      // Discarding here dropped every short snippet or config file outright
      // and every short tail of a longer one, with no error to show for it.
      // A whitespace-only window has nothing to index and is never emitted.
      if (span.content.length > 0) {
        const tokens = counter.count(span.content);
        if (tokens >= options.minChunkTokens || previous === undefined) {
          // Either it stands on its own, or it is the whole document.
          chunks.push({
            content: span.content,
            tokens,
            boundaries: [],
            index: chunkIndex++,
            startPos: span.start,
            endPos: span.end,
            metadata: {
              contentType: options.contentType,
              hasCode: true,
              hasList: false,
              hasTable: false,
              hasHeading: false,
            },
          });
        } else if (span.end > previous.endPos) {
          // Undersized with a predecessor: extend it over the fresh lines,
          // so the text survives without duplicating the overlap.
          const merged = trimmedSpan(text, previous.startPos, span.end);
          previous.content = merged.content;
          previous.tokens = counter.count(merged.content);
          previous.endPos = merged.end;
        }
      }

      // Overlap: the next window starts `overlapLines` back, but always past
      // the start of this one.
      first = overlapLines > 0 ? Math.max(first + 1, i + 1 - overlapLines) : i + 1;
    }
  }

  return chunks;
}

/**
 * Specialized chunking for markdown that preserves code blocks.
 */
async function chunkMarkdownWithCodeBlocks(
  text: string,
  options: Required<SemanticChunkOptions>,
  counter: TokenCounter,
  _boundaries: ChunkBoundary[],
): Promise<Chunk[]> {
  const chunks: Chunk[] = [];
  let chunkIndex = 0;

  // Closed fences, with any info string (`ts`, `python3`, `c++`,
  // `objective-c`). An unclosed fence stays prose, so its text is still kept.
  const codeBlockRegex = /```[^\n`]*\n[\s\S]*?```/g;
  const codeBlocks: Array<{ start: number; end: number }> = [];
  for (const match of text.matchAll(codeBlockRegex)) {
    codeBlocks.push({ start: match.index, end: match.index + match[0].length });
  }

  // Split by code blocks
  let lastEnd = 0;
  const segments: Array<{ start: number; end: number; isCode: boolean }> = [];
  for (const block of codeBlocks) {
    if (block.start > lastEnd) segments.push({ start: lastEnd, end: block.start, isCode: false });
    segments.push({ start: block.start, end: block.end, isCode: true });
    lastEnd = block.end;
  }
  if (lastEnd < text.length) segments.push({ start: lastEnd, end: text.length, isCode: false });

  // Prose between fences is chunked as plain prose. Passing the caller's
  // options through unchanged left `contentType` at 'markdown', which routed
  // straight back into this function — unbounded recursion and a
  // `RangeError: Maximum call stack size exceeded` on every markdown document.
  const proseOptions: SemanticChunkOptions = { ...options, contentType: 'prose' };

  for (const segment of segments) {
    if (segment.isCode) {
      // The whole fence, markers and language tag included: the tag is the
      // best signal a retriever has for "the TypeScript example".
      const body = text.slice(segment.start, segment.end);
      // An empty fence carries nothing worth embedding.
      if (body.replace(/```[^\n`]*/g, '').trim().length === 0) continue;
      chunks.push({
        content: body,
        tokens: counter.count(body),
        boundaries: [],
        index: chunkIndex++,
        startPos: segment.start,
        endPos: segment.end,
        metadata: {
          contentType: 'code',
          hasCode: true,
          hasList: false,
          hasTable: false,
          hasHeading: false,
        },
      });
    } else {
      // Prose gets regular semantic chunking; shift its positions from the
      // segment back into the document.
      const proseChunks = await semanticChunk(text.slice(segment.start, segment.end), proseOptions);
      for (const chunk of proseChunks) {
        chunks.push({
          ...chunk,
          index: chunkIndex++,
          startPos: segment.start + chunk.startPos,
          endPos: segment.start + chunk.endPos,
          metadata: {
            ...chunk.metadata,
            contentType: options.contentType,
            hasCode: codeBlocks.length > 0, // Parent markdown has code
          },
        });
      }
    }
  }

  return chunks;
}

/**
 * Backward-compatible chunk function (original signature).
 */
export async function chunkText(text: string, options?: SemanticChunkOptions): Promise<string[]> {
  const chunks = await semanticChunk(text, options);
  return chunks.map((c) => c.content);
}

/**
 * Analyze text and return chunking recommendations.
 */
export async function analyzeTextForChunking(text: string): Promise<{
  contentType: ContentType;
  estimatedChunks: number;
  recommendedOptions: SemanticChunkOptions;
  detectedFeatures: string[];
}> {
  const contentType = detectContentType(text);
  const counter = createTokenCounter();
  const totalTokens = counter.count(text);

  // Estimate chunks based on content type
  let estimatedChunks: number;
  let recommendedOptions: SemanticChunkOptions;

  switch (contentType) {
    case 'code':
      estimatedChunks = Math.ceil(totalTokens / 256); // Smaller chunks for code
      recommendedOptions = {
        contentType: 'code',
        maxTokens: 256,
        overlapTokens: 32,
        minChunkTokens: 20,
        preserveCodeBlocks: true,
        preserveListItems: false,
        preserveStructure: false,
        adaptiveOverlap: false,
      };
      break;

    case 'data':
      estimatedChunks = Math.ceil(totalTokens / 128); // Even smaller for data
      recommendedOptions = {
        contentType: 'data',
        maxTokens: 128,
        overlapTokens: 16,
        minChunkTokens: 10,
        preserveCodeBlocks: false,
        preserveListItems: false,
        preserveStructure: false,
        adaptiveOverlap: false,
      };
      break;

    case 'markdown': {
      // Count code blocks for estimation
      const codeBlockCount = (text.match(/```/g) || []).length / 2;
      estimatedChunks = Math.ceil(totalTokens / 512) + codeBlockCount;
      recommendedOptions = {
        contentType: 'markdown',
        maxTokens: 512,
        overlapTokens: 64,
        preserveCodeBlocks: true,
        preserveListItems: true,
        preserveStructure: true,
        adaptiveOverlap: true,
      };
      break;
    }

    default:
      estimatedChunks = Math.ceil(totalTokens / 512);
      recommendedOptions = {
        contentType: 'prose',
        maxTokens: 512,
        overlapTokens: 64,
        preserveStructure: true,
        adaptiveOverlap: true,
      };
  }

  // Detect features
  const features: string[] = [];
  if (text.includes('```')) features.push('code-blocks');
  if (text.match(/^#{1,6}\s/m)) features.push('headings');
  if (text.match(/^\s*[-*+]\s/m)) features.push('lists');
  if (text.match(/\|.*\|/)) features.push('tables');
  if (text.match(/^---\n/)) features.push('frontmatter');

  return {
    contentType,
    estimatedChunks,
    recommendedOptions,
    detectedFeatures: features,
  };
}
