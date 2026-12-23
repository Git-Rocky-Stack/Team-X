/**
 * StructuredLogger file-sink specs.
 *
 * Audit F7 — `LoggerOptions.file` was a fully typed public option
 * (`{ path, maxSize?, maxFiles? }`) that the constructor never read and
 * `write()` never honoured; the body carried a bare
 * `// TODO: Add file logging support`. Any caller that configured a log
 * file got silence, with no error to tell them their logs were being
 * dropped on the floor.
 */

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type RetrievalLogEntry, StructuredLogger } from './logging.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'teamx-rag-log-'));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

function readLines(path: string): Array<Record<string, unknown>> {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

type RetrievalEntry = Parameters<StructuredLogger['logRetrieval']>[0];

function retrieval(overrides: Partial<RetrievalEntry> = {}): RetrievalEntry {
  return { event: 'retrieval_completed', companyId: 'c1', data: {}, metadata: {}, ...overrides };
}

/** Entry number `n`, long enough that a few of them fill a small log. */
function paddedRetrieval(n: number): RetrievalEntry {
  return retrieval({ data: { resultCount: n, cacheKey: 'x'.repeat(20) } });
}

function resultCounts(path: string): unknown[] {
  return readLines(path).map((line) => (line.data as RetrievalLogEntry['data']).resultCount);
}

describe('StructuredLogger file sink', () => {
  it('appends each entry to the configured file as one JSON line', () => {
    const path = join(dir, 'rag.log');
    const logger = new StructuredLogger({ console: false, file: { path } });

    logger.logRetrieval(retrieval({ queryText: 'alpha' }));
    logger.logRetrieval(retrieval({ queryText: 'beta' }));

    const lines = readLines(path);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.event).toBe('retrieval_completed');
    expect(lines[0]?.queryText).toBe('alpha');
    expect(lines[1]?.queryText).toBe('beta');
  });

  it('writes entries the level filter admits and drops the rest', () => {
    const path = join(dir, 'rag.log');
    const logger = new StructuredLogger({ console: false, minLevel: 'warn', file: { path } });

    // `logRetrieval` derives the level from the event name: anything
    // containing "failed" is an error, everything else is info. At
    // minLevel 'warn' only the former reaches any sink.
    logger.logRetrieval(retrieval({ event: 'retrieval_failed' }));
    logger.logRetrieval(retrieval());

    const events = readLines(path).map((l) => l.event);
    expect(events).toEqual(['retrieval_failed']);
  });

  it('rotates the file once it exceeds maxSize', () => {
    const path = join(dir, 'rag.log');
    const logger = new StructuredLogger({
      console: false,
      file: { path, maxSize: 200, maxFiles: 3 },
    });

    for (let i = 0; i < 40; i++) {
      logger.logRetrieval(paddedRetrieval(i));
    }

    const rotated = readdirSync(dir).filter((f) => f.startsWith('rag.log.'));
    expect(rotated.length).toBeGreaterThan(0);
    // The live file is always kept under the cap after a rotation.
    expect(statSync(path).size).toBeLessThanOrEqual(400);
  });

  it('keeps at most maxFiles rotated backups', () => {
    const path = join(dir, 'rag.log');
    const logger = new StructuredLogger({
      console: false,
      file: { path, maxSize: 100, maxFiles: 2 },
    });

    for (let i = 0; i < 60; i++) {
      logger.logRetrieval(paddedRetrieval(i));
    }

    const rotated = readdirSync(dir).filter((f) => f.startsWith('rag.log.'));
    expect(rotated.length).toBeLessThanOrEqual(2);
  });

  it('keeps no backups when maxFiles is 0', () => {
    // 0 means "no backups": rotation truncates the live file in place. It
    // used to fall through to the final rename and keep `rag.log.1` anyway.
    const path = join(dir, 'rag.log');
    const logger = new StructuredLogger({
      console: false,
      file: { path, maxSize: 100, maxFiles: 0 },
    });

    for (let i = 0; i < 20; i++) {
      logger.logRetrieval(paddedRetrieval(i));
    }

    expect(readdirSync(dir)).toEqual(['rag.log']);
    expect(statSync(path).size).toBeLessThanOrEqual(200);
    // The entry that triggered the last truncation is still there.
    expect(resultCounts(path).at(-1)).toBe(19);
  });

  it('keeps writing when a rotation fails, and retries it next time', () => {
    // A rotation can fail transiently — on Windows a backup held open by a
    // tail or an antivirus scan throws EBUSY. That used to latch the whole
    // sink off for the life of the process. Here a directory squats on the
    // backup name, so every rotation throws until it is removed.
    const path = join(dir, 'rag.log');
    const blocker = join(dir, 'rag.log.1');
    mkdirSync(blocker);
    writeFileSync(join(blocker, 'held'), 'x', 'utf8');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const logger = new StructuredLogger({
      console: false,
      file: { path, maxSize: 100, maxFiles: 1 },
    });
    for (let i = 0; i < 10; i++) {
      logger.logRetrieval(paddedRetrieval(i));
    }

    // Every entry landed in the live file despite the failing rotations,
    // and the failure was reported once, not once per line.
    expect(resultCounts(path)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(warn).toHaveBeenCalledTimes(1);

    // Once the obstruction clears, the next write rotates normally.
    rmSync(blocker, { recursive: true, force: true });
    logger.logRetrieval(paddedRetrieval(10));

    expect(statSync(blocker).isFile()).toBe(true);
    expect(resultCounts(path)).toEqual([10]);
  });

  it('never throws when the log file cannot be written', () => {
    // `dir` itself is a directory — opening it for append always fails.
    const logger = new StructuredLogger({ console: false, file: { path: dir } });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(() => logger.logRetrieval(retrieval())).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('[rag-logging] file sink disabled'),
      expect.any(String),
    );
  });

  it('does not create a file when no file sink is configured', () => {
    const logger = new StructuredLogger({ console: false });
    logger.logRetrieval(retrieval());

    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('appends to an existing log rather than truncating it', () => {
    const path = join(dir, 'rag.log');
    writeFileSync(path, `${JSON.stringify({ event: 'pre-existing' })}\n`, 'utf8');

    const logger = new StructuredLogger({ console: false, file: { path } });
    logger.logRetrieval(retrieval());

    const events = readLines(path).map((l) => l.event);
    expect(events).toEqual(['pre-existing', 'retrieval_completed']);
  });
});
