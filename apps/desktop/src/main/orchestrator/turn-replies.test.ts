import { describe, expect, it } from 'vitest';

import {
  type FinishedTurn,
  composeInterruptedReply,
  composeReply,
  describeToolsUsed,
} from './turn-replies.js';

const called = (toolName: string, result: unknown) => ({ toolCallId: toolName, toolName, result });
const failed = (toolName: string) => called(toolName, { success: false, error: 'No access.' });

function compose(turn: Partial<FinishedTurn>) {
  const { text = '', toolResults = [] } = turn;
  return composeReply({
    text,
    textAfterTools: text,
    toolResults,
    toolCallsCount: toolResults.length,
    cutShort: false,
    ...turn,
  });
}

describe('composeReply', () => {
  it('leaves the words of the model alone', () => {
    expect(compose({ text: 'Hello ' })).toEqual({ content: 'Hello ', error: null });
  });

  it('names a failure the model did not mention', () => {
    const { content } = compose({
      text: 'Let me check.',
      textAfterTools: '',
      toolResults: [failed('read_file')],
    });
    expect(content).toBe(
      'Let me check.\n\nI couldn\'t finish this. The tool "read file" failed: No access.',
    );
  });

  it('trusts the model when it spoke after the failure', () => {
    const turn = { text: 'I could not read it.', toolResults: [failed('read_file')] };
    expect(compose(turn).content).toBe('I could not read it.');
  });

  it('names an earlier failure too, unless the same tool worked later', () => {
    const silentSuccess = called('list_files', { success: true });
    expect(compose({ toolResults: [failed('read_file'), silentSuccess] }).content).toContain(
      'read file',
    );
    const repaired = [failed('read_file'), called('read_file', { success: true })];
    expect(compose({ toolResults: repaired }).content).toBe("Done. I've taken care of that.");
  });

  it('admits a tool failure without a reason', () => {
    const { content } = compose({ toolResults: [called('read_file', { success: false })] });
    expect(content).toMatch(/failed: It gave no reason\.$/);
  });

  it('is an error when there is no text at all', () => {
    expect(compose({}).error).toBe('provider stream completed without assistant text');
    const cutShort = compose({ cutShort: true });
    expect(cutShort.content).toContain('reached its length limit before any text');
    expect(cutShort.error).toMatch(/length limit/);
  });
});

describe('describeToolsUsed', () => {
  it('names each tool once, in the order of their first use', () => {
    const results = ['read_file', 'create_document', 'read_file'].map((name) => called(name, {}));
    expect(describeToolsUsed(results)).toBe(
      'Before that, this turn had used these tools, and what they did stays: read file, create document.',
    );
  });

  it('marks a tool that never worked, and none that worked once', () => {
    const results = [
      failed('run_command'),
      failed('read_file'),
      called('read_file', {}),
      called('create_document', {}),
      failed('create_document'),
    ];
    expect(describeToolsUsed(results)).toBe(
      'Before that, this turn had used these tools, and what they did stays: run command (failed), read file, create document.',
    );
  });

  it('says nothing when no tool has run', () => expect(describeToolsUsed([])).toBeNull());
});

describe('composeInterruptedReply', () => {
  it('keeps the partial text above the note', () => {
    expect(composeInterruptedReply('Half', 'stalled')).toBe(
      "Half\n\nI couldn't finish that reply because the provider stalled. Please retry.",
    );
    expect(composeInterruptedReply('', 'app closed')).toBe(
      'The app closed before I finished this reply. Please ask again.',
    );
  });
});
