/**
 * RAG (Retrieval-Augmented Generation) types for the intelligence layer.
 * Phase 5 — M28.
 */

/** Content sources that can be embedded and retrieved. */
export type EmbeddingSourceType =
  | 'message'
  | 'ticket'
  | 'vault_file'
  | 'meeting_minutes'
  | 'goal'
  | 'project';
