import { describe, expect, it } from 'vitest';

import { fileTypeLabel } from './file-type.js';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

describe('fileTypeLabel', () => {
  it.each([
    ['Beta brief.docx', DOCX, 'DOCX'],
    ['archive.tar.gz', 'application/gzip', 'GZ'],
    ['README', 'text/plain', 'PLAIN'],
    // A leading dot starts a hidden file's name, not an extension.
    ['.env', 'text/plain', 'PLAIN'],
    ['notes.final version', 'text/markdown', 'MARKDOWN'],
  ])('%s reads as its type', (originalName, mimeType, label) => {
    expect(fileTypeLabel({ originalName, mimeType })).toBe(label);
  });
});
