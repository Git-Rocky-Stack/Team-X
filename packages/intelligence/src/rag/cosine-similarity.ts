/** How alike two embedding vectors are, from -1 to 1. */
export function cosineSimilarity(a: number[], b: number[]): number {
  // Vectors of different lengths come from different embedding spaces.
  // Scoring the shared prefix made [1, 0] a perfect match for
  // [1, 0, 0, 0, 9, 9]; report no similarity instead, as for a zero vector.
  if (a.length !== b.length) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (left === undefined || right === undefined) continue;
    dot += left * right;
    normA += left * left;
    normB += right * right;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}
