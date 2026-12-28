#!/usr/bin/env node
// Decides what a run of .github/workflows/release.yml may make.
//
// A release needs no signing key on anybody's computer. GitHub signs every merge
// into `main` with its own key, and the tag is made on GitHub when the maintainer
// publishes the draft. What makes that safe is checked here, before anything is
// built: the run is on `main`, GitHub vouches for the commit, and the version is
// not out yet. A dry run may start anywhere.
//
// Usage: node scripts/plan-release.mjs   (in GitHub Actions; reads its variables)
// Output: tag=v<version> in $GITHUB_OUTPUT
// Exit:  0 go ahead; 1 no release may be made from here

import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** Pure decision. No problems means go ahead. */
export function planRelease({ shouldPublish, ref, version, isCommitSigned, isTagTaken }) {
  const tag = `v${version}`;
  const problems = [];
  if (!shouldPublish) return { tag, problems };
  if (!VERSION.test(version)) {
    problems.push(`"${version}" is not a version a release can have.`);
  }
  if (ref !== 'refs/heads/main') {
    problems.push(`A release is made from main, not from ${ref || 'an unknown branch'}.`);
  }
  if (!isCommitSigned) {
    problems.push('The commit has no signature GitHub can verify. Merge it into main on GitHub.');
  }
  if (isTagTaken) {
    problems.push(`${tag} is released already. Raise the version first.`);
  }
  return { tag, problems };
}

/** Throws when GitHub does not answer: not knowing is no reason to go ahead. */
export async function readGitHub({ repo, sha, tag, token, fetchImpl = fetch }) {
  const get = async (path) => {
    const response = await fetchImpl(`https://api.github.com/repos/${repo}/${path}`, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`);
    return response.json();
  };
  const commit = await get(`commits/${sha}`);
  // Everything that begins with the tag's name, so a beta comes back for its release too.
  const refs = await get(`git/matching-refs/tags/${tag}`);
  return {
    isCommitSigned: commit.commit?.verification?.verified === true,
    isTagTaken: refs.some(({ ref }) => ref === `refs/tags/${tag}`),
  };
}

async function main() {
  const { PUBLISH, GH_TOKEN, GITHUB_OUTPUT, GITHUB_REF, GITHUB_REPOSITORY, GITHUB_SHA } =
    process.env;
  const shouldPublish = PUBLISH === 'true';
  const { version } = JSON.parse(
    readFileSync(join(REPO_ROOT, 'apps', 'desktop', 'package.json'), 'utf8'),
  );
  const found = shouldPublish
    ? await readGitHub({
        repo: GITHUB_REPOSITORY,
        sha: GITHUB_SHA,
        tag: `v${version}`,
        token: GH_TOKEN,
      })
    : { isCommitSigned: false, isTagTaken: false };
  const { tag, problems } = planRelease({
    shouldPublish,
    ref: GITHUB_REF ?? '',
    version,
    ...found,
  });
  for (const problem of problems) console.error(`::error::${problem}`);
  if (problems.length > 0) return 1;
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `tag=${tag}\n`);
  console.log(shouldPublish ? `Releasing ${tag} from ${GITHUB_SHA}.` : `Dry run for ${tag}.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
