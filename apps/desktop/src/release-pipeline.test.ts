/**
 * Release-pipeline pins (audit 2026-10-07 P0-4).
 *
 * The release workflow only runs for a release, so a regression in it would
 * surface at the worst possible moment. These pins keep the guarantees in
 * place: signing cannot be switched off in config, an unsigned build cannot
 * ship by accident, installers are install-smoked, and every release carries
 * provenance and an SBOM.
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const workflow = readFileSync(join(root, '.github', 'workflows', 'release.yml'), 'utf8');
const builder = readFileSync(join(here, '..', 'electron-builder.yml'), 'utf8');

/** The `run:` body of a named step. */
function step(name: string): string {
  const at = workflow.indexOf(`- name: ${name}`);
  expect(at, `step "${name}" is missing`).toBeGreaterThan(-1);
  const next = workflow.indexOf('\n      - name:', at + 1);
  return workflow.slice(at, next === -1 ? undefined : next);
}

describe('electron-builder.yml', () => {
  it('no longer disables macOS signing', () => {
    // `-` here could take the place of a certificate; release.yml gives it when there is none.
    expect(builder).not.toMatch(/^\s*identity:/m);
    expect(builder).toMatch(/hardenedRuntime: true/);
  });
});

describe('release.yml — signing', () => {
  it('exports only credentials that exist, so an empty secret cannot break the build', () => {
    const s = step('Configure code signing');
    expect(s).toContain('export_if_set');
    expect(s).toContain('CSC_IDENTITY_AUTO_DISCOVERY=false');
    // Every signing secret flows through this step, not straight into the build.
    for (const secret of ['CSC_LINK', 'WIN_CSC_LINK', 'APPLE_ID']) {
      expect(s).toContain(`secrets.${secret}`);
    }
    expect(step('Build + Package (${{ matrix.platform }})')).not.toContain('secrets.CSC_LINK');
  });

  it('fails an unsigned Windows or macOS build unless the override is set on purpose', () => {
    for (const name of ['Verify code signatures (Windows)', 'Verify code signatures (macOS)']) {
      const s = step(name);
      expect(s).toContain('vars.TEAMX_ALLOW_UNSIGNED_RELEASE');
      expect(s).toMatch(/throw "Windows artifacts are unsigned|macOS artifacts are unsigned/);
      // A configured-but-broken signature never falls through to the override.
      expect(s).toMatch(/Signing was configured/);
    }
    expect(step('Verify code signatures (Windows)')).toContain('Get-AuthenticodeSignature');
    const mac = step('Verify code signatures (macOS)');
    expect(mac).toContain('codesign --verify --deep --strict');
    expect(mac).toContain('spctl --assess');
    expect(mac).toContain('stapler validate');
  });

  it('signs in to Azure without a stored password, right before it packages', () => {
    expect(workflow).not.toContain('AZURE_CLIENT_SECRET');
    const login = step('Sign in to Azure');
    // This action runs beside the right to sign, so its code is pinned.
    expect(login).toMatch(/uses: azure\/login@[0-9a-f]{40} # v/);
    expect(login).toContain("if: steps.signing.outputs.mode == 'azure-trusted-signing'");
    // GitHub's identity lasts minutes and packaging takes longer, so the token comes first.
    const order = ['Test', 'Sign in to Azure', 'Get the signing token', 'Build + Package'].map(
      (name) => workflow.indexOf(`- name: ${name}`),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(Math.min(...order)).toBeGreaterThan(-1);
    // Signing about 180 files doubles the packaging time: the job takes half an hour.
    const build = workflow.slice(workflow.indexOf('\n  build:'), workflow.indexOf('\n  publish:'));
    expect(Number(/timeout-minutes: (\d+)/.exec(build)?.[1])).toBeGreaterThanOrEqual(45);
  });

  it('may sign only on main, where only reviewed code is', () => {
    const build = workflow.slice(workflow.indexOf('\n  build:'), workflow.indexOf('\n  publish:'));
    expect(build).toContain(
      "environment: ${{ matrix.platform == 'win' && github.ref == 'refs/heads/main' && 'release' || '' }}",
    );
    expect(build).toMatch(/permissions:\n {6}contents: read\n {6}id-token: write\n/);
    // Elsewhere there is no identity to sign with, and a dry run goes on unsigned.
    expect(step('Configure code signing')).toContain(
      "MAY_SIGN: ${{ github.ref == 'refs/heads/main' }}",
    );
  });

  it('checks that the publisher is the one installed apps will accept updates from', () => {
    const s = step('Verify code signatures (Windows)');
    expect(s).toContain("GetNameInfo('SimpleName', $false)");
    expect(s).toContain('app-update.yml');
  });

  it('tells release readers when a platform shipped unsigned', () => {
    expect(step('Pick release notes')).toContain('Unsigned build.');
  });
});

// These run the steps themselves, with stand-ins for the tools they call. A machine
// with Windows has no bash to count on; the macOS and Linux checks run them.
describe.skipIf(process.platform === 'win32')(
  'release.yml: a Mac app without a certificate',
  () => {
    let dir = '';
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    /** Runs a step's script in a folder with a packaged app. Each tool is a shell line. */
    function runStep(name: string, tools: Record<string, string>, env: Record<string, string>) {
      const lines = step(name).split('\n');
      const body = lines.slice(lines.indexOf('        run: |') + 1);
      const end = body.findIndex((line) => line !== '' && !line.startsWith(' '.repeat(10)));
      const script = body.slice(0, end === -1 ? undefined : end).join('\n');
      dir = realpathSync(mkdtempSync(join(tmpdir(), 'teamx-release-')));
      mkdirSync(join(dir, 'release', '1.0.0', 'mac-arm64', 'Team-X.app'), { recursive: true });
      mkdirSync(join(dir, 'bin'));
      for (const [tool, line] of Object.entries(tools)) {
        writeFileSync(join(dir, 'bin', tool), `#!/bin/sh\n${line}\n`, { mode: 0o755 });
      }
      const PATH = `${join(dir, 'bin')}:${process.env.PATH}`;
      // With the options GitHub gives to `shell: bash`.
      const options = ['--noprofile', '--norc', '-eo', 'pipefail'];
      return spawnSync('bash', [...options, '-c', script], {
        cwd: dir,
        encoding: 'utf8',
        env: { PATH, ...env },
      });
    }

    const gate = (codesign: string, ALLOW_UNSIGNED: string) =>
      runStep(
        'Verify code signatures (macOS)',
        { codesign, spctl: 'exit 3', xcrun: 'exit 65' },
        { SIGNING_MODE: 'unsigned', ALLOW_UNSIGNED },
      );

    it('never ships a broken signature, also when unsigned builds are allowed', () => {
      const result = gate('exit 1', 'true');
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('has no signature or a broken one');
      expect(existsSync(join(dir, 'release', 'unsigned', 'mac.txt'))).toBe(false);
    });

    it('ships a whole one without a certificate only when that is allowed', () => {
      expect(gate('exit 0', 'true').status).toBe(0);
      expect(existsSync(join(dir, 'release', 'unsigned', 'mac.txt'))).toBe(true);
      rmSync(dir, { recursive: true, force: true });
      expect(gate('exit 0', '').status).toBe(1);
    });

    it('stops when half of a certificate is set', () => {
      const secrets = [
        'CSC_LINK',
        'CSC_KEY_PASSWORD',
        'APPLE_ID',
        'APPLE_APP_SPECIFIC_PASSWORD',
        'APPLE_TEAM_ID',
      ];
      const configure = (set: string[]) => {
        rmSync(dir, { recursive: true, force: true });
        const values = secrets.map((name) => [name, set.includes(name) ? 'x' : '']);
        const { status } = runStep(
          'Configure code signing',
          {},
          {
            PLATFORM: 'mac',
            GITHUB_ENV: 'env.txt',
            GITHUB_OUTPUT: 'output.txt',
            ...Object.fromEntries(values),
          },
        );
        const output = join(dir, 'output.txt');
        return status === 0 ? readFileSync(output, 'utf8').trim() : status;
      };
      expect(configure([])).toBe('mode=unsigned');
      expect(configure(secrets)).toBe('mode=developer-id');
      expect(configure(['CSC_LINK'])).toBe(1);
      expect(configure(['CSC_KEY_PASSWORD'])).toBe(1);
      expect(configure(['CSC_LINK', 'CSC_KEY_PASSWORD'])).toBe(1);
    });

    it('signs without a certificate only when there is none', () => {
      const packaging = (SIGNING_MODE: string) =>
        runStep(
          'Build + Package (${{ matrix.platform }})',
          { pnpm: 'echo "$@"' },
          { PLATFORM: 'mac', SIGNING_MODE },
        ).stdout;
      expect(packaging('unsigned')).toContain('-c.mac.identity=- -c.mac.hardenedRuntime=false');
      rmSync(dir, { recursive: true, force: true });
      const signed = packaging('developer-id');
      expect(signed).toContain('electron-builder --mac --publish never');
      expect(signed).not.toContain('-c.mac');
      // Both steps are told what the first one decided.
      for (const name of [
        'Build + Package (${{ matrix.platform }})',
        'Verify code signatures (macOS)',
      ]) {
        expect(step(name)).toContain('SIGNING_MODE: ${{ steps.signing.outputs.mode }}');
      }
    });
  },
);

describe('release.yml — install smoke', () => {
  it('installs, launches and uninstalls the real Windows and macOS installers', () => {
    const win = step('Install, launch, uninstall (Windows)');
    expect(win).toContain("-ArgumentList '/S'");
    expect(win).toContain('Uninstall');
    expect(win).toContain('HasExited');
    const mac = step('Install, launch, uninstall (macOS)');
    expect(mac).toContain('hdiutil attach');
    expect(mac).toContain('kill -0');
    expect(mac).toContain('codesign --verify --deep --strict "${app}"');
  });

  it('still boots the AppImage with FUSE 2 absent', () => {
    expect(step('Smoke-test AppImage (Linux)')).toContain('libfuse\\.so\\.2');
  });

  it('checks the packaged renderer CSP', () => {
    expect(step('Verify packaged renderer CSP')).toContain('check-packaged-csp.mjs');
  });
});

describe('release.yml — provenance', () => {
  it('attests every installer and attaches an SBOM', () => {
    expect(step('Attest build provenance')).toContain('actions/attest-build-provenance@');
    expect(step('Generate SBOM (SPDX)')).toContain('spdx-json');
    expect(workflow).toContain('artifacts/Team-X-*-sbom.spdx.json');
    expect(workflow).toMatch(/id-token: write/);
    expect(workflow).toMatch(/attestations: write/);
  });
});

describe('release.yml — who starts it and what it tags', () => {
  const trigger = workflow.slice(workflow.indexOf('\non:'), workflow.indexOf('\npermissions:'));

  it('is started on GitHub, so no one needs a signing key', () => {
    expect(trigger).toContain('workflow_dispatch:');
    // Publishing the draft makes the tag. A run for that tag would build it all again
    // and turn the published release back into a draft.
    expect(trigger).not.toMatch(/^ {2}(push|create|release):/m);
  });

  it('is a dry run unless a release is asked for', () => {
    expect(trigger).toMatch(/publish:[\s\S]*type: boolean[\s\S]*default: false/);
    expect(workflow).toMatch(/ {2}publish:\n[\s\S]*? {4}if: inputs\.publish\n/);
  });

  it('checks what may be released before it builds', () => {
    expect(step('Decide what to release')).toContain('node scripts/plan-release.mjs');
    expect(workflow).toMatch(/ {2}build:\n[\s\S]*? {4}needs: plan\n/);
  });

  it('tags the commit it built, not whatever main is by then', () => {
    const s = step('Create Release');
    expect(s).toContain('tag_name: ${{ needs.plan.outputs.tag }}');
    expect(s).toContain('target_commitish: ${{ github.sha }}');
    expect(s).toContain('draft: true');
    // The run is on `main`, so its ref name is not the version.
    expect(workflow).not.toMatch(/github\.ref_name|GITHUB_REF_NAME/);
  });

  it('keeps a dry run from cancelling a release', () => {
    expect(workflow).toContain('group: release-${{ github.ref }}-${{ inputs.publish }}');
    expect(workflow).toContain('cancel-in-progress: ${{ !inputs.publish }}');
  });

  it('packages Linux on a pinned machine', () => {
    // The AppImage tools do not start on Ubuntu 26.04, which `ubuntu-latest` became.
    expect(workflow).toMatch(/- os: ubuntu-24\.04\n\s+platform: linux/);
  });
});
