// scripts/plan-release.mjs: what a run of release.yml may make. Nobody needs a
// signing key for a release, because GitHub signs every merge into `main`. So the
// release has to come from `main`, from a commit GitHub vouches for.

import { describe, expect, it, vi } from 'vitest';

// @ts-expect-error — .mjs script with implicit module resolution; vitest resolves at runtime.
import { planRelease, readGitHub } from '../../../scripts/plan-release.mjs';

const release = {
  shouldPublish: true,
  ref: 'refs/heads/main',
  version: '3.6.0',
  isCommitSigned: true,
  isTagTaken: false,
};

describe('planRelease', () => {
  it('names the tag after the version', () => {
    expect(planRelease(release)).toEqual({ tag: 'v3.6.0', problems: [] });
  });

  it('refuses a release from any other branch or tag', () => {
    for (const ref of ['refs/heads/feature', 'refs/heads/main-2', 'refs/tags/v3.6.0', '']) {
      expect(planRelease({ ...release, ref }).problems, ref).toEqual([
        expect.stringContaining('main'),
      ]);
    }
  });

  it('refuses a commit without a valid signature', () => {
    expect(planRelease({ ...release, isCommitSigned: false }).problems).toEqual([
      expect.stringContaining('signature'),
    ]);
  });

  it('refuses a version that is out already', () => {
    expect(planRelease({ ...release, isTagTaken: true }).problems).toEqual([
      expect.stringContaining('v3.6.0'),
    ]);
  });

  it('refuses a version that would not make a release tag', () => {
    for (const version of ['', '3.6', 'v3.6.0', '3.6.0\nx=1', '3.6.0 beta']) {
      expect(planRelease({ ...release, version }).problems, version).toHaveLength(1);
    }
    expect(planRelease({ ...release, version: '3.7.0-beta.1' }).problems).toEqual([]);
  });

  it('lets a dry run start anywhere', () => {
    const dryRun = {
      shouldPublish: false,
      ref: 'refs/heads/feature',
      version: '3.6.0',
      isCommitSigned: false,
      isTagTaken: true,
    };
    expect(planRelease(dryRun)).toEqual({ tag: 'v3.6.0', problems: [] });
  });
});

describe('readGitHub', () => {
  const asked = { repo: 'owner/app', sha: 'abc', tag: 'v3.6.0', token: 't' };
  const answer = (verified: unknown, refs: string[], status = 200) =>
    vi.fn(async (url: string) => ({
      ok: status === 200,
      status,
      json: async () =>
        url.includes('/commits/')
          ? { commit: { verification: { verified } } }
          : refs.map((ref) => ({ ref })),
    }));

  it('reads the signature of the commit and whether the tag exists', async () => {
    const fetchImpl = answer(true, ['refs/tags/v3.6.0']);
    expect(await readGitHub({ ...asked, fetchImpl })).toEqual({
      isCommitSigned: true,
      isTagTaken: true,
    });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      'https://api.github.com/repos/owner/app/commits/abc',
      'https://api.github.com/repos/owner/app/git/matching-refs/tags/v3.6.0',
    ]);
  });

  it('does not take a longer tag for this one', async () => {
    const fetchImpl = answer(true, ['refs/tags/v3.6.0-beta.1']);
    expect((await readGitHub({ ...asked, fetchImpl })).isTagTaken).toBe(false);
  });

  it('counts only a clear yes as signed', async () => {
    for (const verified of [false, undefined, 'true']) {
      const fetchImpl = answer(verified, []);
      expect((await readGitHub({ ...asked, fetchImpl })).isCommitSigned).toBe(false);
    }
  });

  it('stops when GitHub does not answer', async () => {
    await expect(readGitHub({ ...asked, fetchImpl: answer(true, [], 500) })).rejects.toThrow('500');
  });
});
