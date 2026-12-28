import { describe, expect, it } from 'vitest';

import { parseLabels } from './ticket-labels.js';

describe('parseLabels', () => {
  it('reads a stored array', () => {
    expect(parseLabels('["ui","launch"]')).toEqual(['ui', 'launch']);
  });

  it('reads damaged or unexpected values as no labels', () => {
    for (const json of ['', 'null', '{"a":1}', '"ui"', '[1,null]']) {
      expect(parseLabels(json)).toEqual([]);
    }
  });
});
