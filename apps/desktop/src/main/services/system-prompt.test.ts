import { describe, expect, it } from 'vitest';

import { appendExecutionPolicy, appendShellAccess } from './system-prompt.js';

describe('standing rules in the system prompt', () => {
  it('appends the execution-truthfulness policy block', () => {
    const prompt = appendExecutionPolicy('You are a CEO.');
    expect(prompt).toContain('## Execution Policy');
    expect(prompt).toContain('Only say an action is completed');
    expect(prompt).toContain('recorded, delegated, pending, or blocked');
    expect(prompt).toContain('ASAP, now, begin, start, staff, or onboard');
    expect(prompt).toContain('Do not invent future deadlines');
    expect(prompt).toContain('onboard that person against the active ticket or project');
    expect(prompt).toContain('dispatch the work with an available tool');
    expect(prompt).toContain('no team action was started');
    expect(prompt).toContain(
      'use create_document for txt, md, csv, json, html, docx, xlsx, or pptx',
    );
    expect(prompt).toContain('Legacy doc, xls, and ppt requests');
    expect(prompt).toContain('available in Files and Artifacts');
    expect(prompt).toContain('Verified Active Roster');
    expect(prompt).toContain('Never invent employee IDs');
  });

  it('replaces what the role says about the shell, but not about delegating', () => {
    const prompt = appendShellAccess('You do not have shell access.');
    expect(prompt).toMatch(/^You do not have shell access\.\n\n## Shell Access/);
    expect(prompt).toContain('This replaces what your role says about having no shell access');
    expect(prompt).toContain('You still delegate code changes');
  });
});
