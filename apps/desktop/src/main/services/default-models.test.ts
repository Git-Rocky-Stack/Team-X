import { calcCostUsd } from '@team-x/telemetry-core';
import { describe, expect, it } from 'vitest';

import { DEFAULT_MODEL_BY_KIND } from './provider-factory.js';

describe('default models', () => {
  // An unknown price would leave a new employee's spend out of every budget.
  // OpenRouter is left out: it reports the charge with each reply.
  it.each(Object.entries(DEFAULT_MODEL_BY_KIND).filter(([kind]) => kind !== 'openrouter'))(
    '%s has a known price for %s',
    (kind, model) => {
      const id = kind === 'ollama' ? `ollama/${model}` : model;
      expect(calcCostUsd(id, 1000, 1000).known).toBe(true);
    },
  );
});
