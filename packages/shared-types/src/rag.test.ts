import { describe, expect, it } from 'vitest';
import type { EmbeddingSourceType } from './rag.js';

describe('RAG types', () => {
  it('EmbeddingSourceType is a valid union', () => {
    const types: EmbeddingSourceType[] = [
      'message',
      'ticket',
      'vault_file',
      'meeting_minutes',
      'goal',
      'project',
    ];
    expect(types).toHaveLength(6);
  });
});
