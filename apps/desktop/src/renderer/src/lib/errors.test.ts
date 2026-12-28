import { describe, expect, it } from 'vitest';

import { errorMessage } from './errors';

describe('errorMessage', () => {
  it('strips the Electron wrapper and the channel tag', () => {
    const wrapped = new Error(
      "Error invoking remote method 'vault.upload': Error: [ipc] vault.upload: sourcePath is required",
    );
    expect(errorMessage(wrapped)).toBe('SourcePath is required');
  });

  it('keeps a plain message as it is', () => {
    expect(errorMessage(new Error('Provider refused the key.'))).toBe('Provider refused the key.');
    expect(errorMessage('Disk full')).toBe('Disk full');
  });

  it('falls back when there is nothing to say', () => {
    expect(errorMessage(new Error(''), 'Could not save.')).toBe('Could not save.');
    expect(errorMessage(undefined, 'Could not save.')).toBe('Could not save.');
    expect(errorMessage({ code: 7 })).toBe('Something went wrong.');
  });
});
