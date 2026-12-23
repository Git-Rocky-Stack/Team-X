/** Reads the structure of a text: what kind it is, where it may be split, how dense it is. */

/**
 * Content type detection for adaptive chunking.
 */
export type ContentType = 'prose' | 'code' | 'mixed' | 'data' | 'markdown';

/**
 * Detected structural boundary in text.
 */
export interface ChunkBoundary {
  /** Position in text (character index) */
  position: number;

  /** Type of boundary */
  type: 'paragraph' | 'sentence' | 'code_block' | 'list' | 'heading' | 'table' | 'frontmatter';

  /** Preference strength (0-1, higher = prefer splitting here) */
  strength: number;

  /** Associated metadata */
  metadata?: {
    language?: string; // For code blocks
    level?: number; // For headings
    delimiter?: string; // For list items
  };
}

/**
 * Detect content type from text sample.
 */
export function detectContentType(text: string, sampleSize = 500): ContentType {
  const sample = text.slice(0, sampleSize);

  // Check for code patterns
  const codeIndicators = [
    /^(function|const|let|var|class|import|export|def|return)\s/m,
    /^\s*(if|for|while|switch|catch|try|finally)\s*\{/m,
    /^\s*```[a-z]*\n/m, // Code fence
    /^\s*(public|private|protected|static|async|await)\s/m,
    /[{}<>]=/, // Common in code
  ];

  const codeScore = codeIndicators.reduce((sum, pattern) => {
    return sum + (pattern.test(sample) ? 1 : 0);
  }, 0);

  // Check for data patterns (JSON, CSV, etc.)
  const dataIndicators = [
    /^\s*[\{\[].*[\}\]],?\s*$/m, // JSON/array
    /^\s*"[^"]+"\s*(,"[^"]+"\s*)*\s*$/m, // CSV
    /^\s*\w+\s*=\s*\w+/m, // Key-value pairs
  ];

  const dataScore = dataIndicators.reduce((sum, pattern) => {
    return sum + (pattern.test(sample) ? 1 : 0);
  }, 0);

  // Check for markdown patterns
  const markdownIndicators = [
    /^#{1,6}\s/m, // Headings
    /^\s*[-*+]\s*$/m, // Horizontal rules
    /\[.*\]\(.*\)/, // Links
    /^\s*```/m, // Code fences
    /^\s*\*[^*]+\*\s*/m, // Bold
    /^\s*_[^_]+_\s*/m, // Italic
    /^\s*[-*+]\s+/m, // Lists
  ];

  const markdownScore = markdownIndicators.reduce((sum, pattern) => {
    return sum + (pattern.test(sample) ? 1 : 0);
  }, 0);

  // Determine content type
  if (codeScore >= 3) return 'code';
  if (dataScore >= 2) return 'data';
  if (markdownScore >= 2) return 'markdown';
  if (codeScore > 0 || markdownScore > 0) return 'mixed';
  return 'prose';
}

/**
 * Detect structural boundaries in text.
 */
export function detectBoundaries(text: string, contentType: ContentType): ChunkBoundary[] {
  const boundaries: ChunkBoundary[] = [];

  if (contentType === 'code' || contentType === 'data') {
    // For code/data, detect line-based boundaries
    const lines = text.split('\n');
    let currentPos = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      const lineLength = line.length + 1; // +1 for newline

      // Detect empty lines (paragraph boundaries)
      if (line.trim() === '') {
        boundaries.push({
          position: currentPos + lineLength,
          type: 'paragraph',
          strength: 0.9,
        });
      }

      // Detect code blocks (markdown fences)
      if (line.trim().startsWith('```')) {
        boundaries.push({
          position: currentPos,
          type: 'code_block',
          strength: 1.0,
          metadata: { language: line.trim().slice(3).trim() || 'text' },
        });
      }

      currentPos += lineLength;
    }
  }

  // For prose and markdown, detect richer structure
  if (contentType === 'prose' || contentType === 'markdown' || contentType === 'mixed') {
    // Detect headings
    const headingRegex = /^(#{1,6})\s+\S/gm;
    for (const match of text.matchAll(headingRegex)) {
      boundaries.push({
        position: match.index,
        type: 'heading',
        strength: 0.95,
        metadata: { level: (match[1] ?? '').length },
      });
    }

    // Detect code blocks (fenced)
    const fenceRegex = /`{3}([a-z]*)\n([\s\S]*?)```{3}/g;
    for (const match of text.matchAll(fenceRegex)) {
      boundaries.push({
        position: match.index,
        type: 'code_block',
        strength: 1.0,
        metadata: { language: match[1] || 'text' },
      });
      boundaries.push({
        position: match.index + match[0].length,
        type: 'code_block',
        strength: 1.0,
        metadata: { language: match[1] || 'text' },
      });
    }

    // Detect list items
    const listRegex = /^([^\S\r\n\u2028\u2029]*)([-*+]|\d+\.)\s/gm;
    for (const match of text.matchAll(listRegex)) {
      boundaries.push({
        position: match.index + (match[1] ?? '').length,
        type: 'list',
        strength: 0.7,
        metadata: { delimiter: match[2] },
      });
    }

    // Detect tables (basic)
    const tableRegex = /\|[^|\n]+\|/g;
    let inTable = false;
    let tableStart = 0;
    for (const match of text.matchAll(tableRegex)) {
      if (!inTable) {
        tableStart = match.index;
        inTable = true;
      }
      // Check if table ends
      const afterMatch = text.slice(match.index + match[0].length);
      if (!afterMatch.startsWith('|') && afterMatch.trim().length > 0) {
        boundaries.push({
          position: tableStart,
          type: 'table',
          strength: 0.8,
        });
        inTable = false;
      }
    }

    // Detect frontmatter (YAML/TOML)
    const frontmatterRegex = /^---\n([\s\S]*?)\n---\n/;
    const frontmatterMatch = text.match(frontmatterRegex);
    if (frontmatterMatch) {
      boundaries.push({
        position: 0,
        type: 'frontmatter',
        strength: 1.0,
      });
      boundaries.push({
        position: frontmatterMatch[0].length,
        type: 'frontmatter',
        strength: 1.0,
      });
    }

    // Detect sentences (for prose)
    const sentenceRegex = /[.!?]\s+(?=[A-Z"'])/g;
    for (const match of text.matchAll(sentenceRegex)) {
      boundaries.push({
        position: match.index + match[0].length,
        type: 'sentence',
        strength: 0.6,
      });
    }

    // Detect paragraphs (double newlines)
    const paragraphRegex = /\n\n+/g;
    for (const match of text.matchAll(paragraphRegex)) {
      boundaries.push({
        position: match.index,
        type: 'paragraph',
        strength: 0.8,
      });
    }
  }

  // Sort boundaries by position
  boundaries.sort((a, b) => a.position - b.position);

  return boundaries;
}

/**
 * Calculate content density for adaptive overlap.
 * Dense content (complex terms) needs more overlap to maintain context.
 */
export function calculateContentDensity(text: string): {
  averageWordLength: number;
  uniqueWordRatio: number;
  density: number; // 0-1, higher = denser
} {
  const words = text.match(/[a-zA-Z0-9]+/g) || [];
  if (words.length === 0) {
    return { averageWordLength: 0, uniqueWordRatio: 0, density: 0 };
  }

  const totalLength = words.join('').length;
  const averageWordLength = totalLength / words.length;

  const uniqueWords = new Set(words.map((w) => w.toLowerCase()));
  const uniqueWordRatio = uniqueWords.size / words.length;

  // Density combines word length and uniqueness
  const density = Math.min(1, (averageWordLength / 10 + uniqueWordRatio) / 2);

  return { averageWordLength, uniqueWordRatio, density };
}
