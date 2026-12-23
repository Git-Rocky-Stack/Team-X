import { describe, expect, it } from 'vitest';

import { significantTerms } from './terms.js';

describe('significantTerms', () => {
  it('drops the punctuation that ends a sentence but keeps what is part of a name', () => {
    expect(significantTerms("Use C++, C# and node.js. Don't stop-gap it...")).toEqual([
      'use',
      'c++',
      'c#',
      'node.js',
      "don't",
      'stop-gap',
    ]);
  });

  it('reads a long run of punctuation without stalling', () => {
    const started = performance.now();
    expect(significantTerms(`alpha${"'".repeat(300_000)} beta`)).toEqual(['alpha', 'beta']);
    significantTerms(`alpha${"'".repeat(300_000)}beta`);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
