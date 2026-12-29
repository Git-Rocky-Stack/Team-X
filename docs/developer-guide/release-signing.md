# Release Signing and Verification

Team-X releases are built by `.github/workflows/release.yml`. This page covers the credentials the workflow needs to sign installers, what it verifies before a release can publish, and how to dry-run the whole pipeline before a release.

It answers finding P0-4 of the [2026-10-07 engineering audit](../CODEBASE_AUDIT_2026-10-07.md): installers were unsigned, and macOS signing was switched off in config.

## What a release run does

First, `scripts/plan-release.mjs` decides whether a release may be made at all: only from `main`, only from a commit GitHub has signed, and only under a version that is not out yet. [Making a release](governance.md#making-a-release) has the steps.

Then, for each platform (Windows, macOS, Linux):

1. Lint, typecheck and test.
2. **Configure code signing.** Exports only the credentials that exist. An empty secret is never passed to electron-builder.
3. Build and package.
4. **Verify packaged renderer CSP.** The renderer inside the installer must carry the strict production policy.
5. **Verify code signatures.**
   - **Windows:** every installer and app executable must have a `Valid` Authenticode signature.
   - **macOS:** every `Team-X.app` must pass `codesign --verify --deep --strict`. No setting excuses this. It must also carry a stapled notarization ticket and be accepted by Gatekeeper (`spctl`), which only a build with a certificate can.
6. **Install, launch, uninstall.**
   - **Windows:** runs the real x64 NSIS installer silently, launches the installed app and requires it to stay up for 25 seconds. It also checks the installed executable and uninstaller signatures, then uninstalls and confirms the files are gone.
   - **macOS:** mounts the DMG, copies the app out, checks its signature again, launches it, then removes it.
   - **Linux:** boots the AppImage on a host with FUSE 2 removed.

Then, once for the release:

7. A consolidated `SHA256SUMS.txt`.
8. **Build provenance.** A Sigstore-backed attestation for every installer. Anyone can verify it with `gh attestation verify <file> --repo Git-Rocky-Stack/Team-X`.
9. An **SPDX SBOM** (`Team-X-<tag>-sbom.spdx.json`) attached to the release.
10. A **draft** GitHub Release. A maintainer publishes it by hand, and GitHub makes the tag.

## Credentials

Add credentials under **Settings → Secrets and variables → Actions**. The workflow detects which ones are present.

### macOS: Developer ID and notarization (all five required)

| Secret | Value |
| --- | --- |
| `CSC_LINK` | Base64 of the Developer ID Application `.p12` |
| `CSC_KEY_PASSWORD` | The `.p12` export password |
| `APPLE_ID` | Apple ID email of the developer account |
| `APPLE_APP_SPECIFIC_PASSWORD` | An app-specific password from appleid.apple.com |
| `APPLE_TEAM_ID` | The 10-character team ID |

If the certificate is present but any of the notarization secrets are missing, the run fails rather than shipping a signed but un-notarized app. Gatekeeper rejects un-notarized apps, so they cannot auto-update either. Enrolment steps are in [the macOS code-signing plan](../handoffs/2026-05-10-mac-codesigning-plan.md).

**Without a certificate** the workflow passes `-c.mac.identity=-` to electron-builder. That gives the app an ad hoc signature: it says nothing about who made the app, but it covers all of it. Two rules come with it:

- **Keep `identity` out of `electron-builder.yml`.** electron-builder looks for a certificate with that text in its name first and signs ad hoc if it finds none. With `-` there, a certificate without a hyphen in its name would be passed over without a warning.
- **The hardened runtime is off for such a build** (`-c.mac.hardenedRuntime=false`). With it, macOS may refuse to load the Electron libraries, because an ad hoc signature names no team. GitHub's Macs run with System Integrity Protection off and do not show this, so a passing run is no proof.

What macOS says to the person who downloads the app (seen on macOS 15 and 26):

| Signature | First start |
| --- | --- |
| Certificate and notarization | Not tried yet: there is no certificate |
| Ad hoc, whole | "Not Opened". **Open Anyway** is in System Settings |
| Broken, as in v3.6.0 for Apple Silicon | "is damaged and can't be opened". No **Open Anyway** |

The steps for both are in [macOS does not open Team-X](../user-guide/troubleshooting.md#macos-does-not-open-team-x).

### Windows: pick one

**Azure Trusted Signing** (now called Artifact Signing) is what Team-X uses. Since 2023, new OV and EV certificates are issued on hardware tokens and cannot be exported as a `.pfx`, which makes Trusted Signing the practical choice for CI.

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `AZURE_TENANT_ID` | Entra tenant of the signing identity |
| Secret | `AZURE_CLIENT_ID` | Client ID of the signing identity |
| Variable | `AZURE_SIGNING_ENDPOINT` | e.g. `https://eus.codesigning.azure.net/` |
| Variable | `AZURE_SIGNING_ACCOUNT` | Trusted Signing account name |
| Variable | `AZURE_SIGNING_PROFILE` | Certificate profile name |
| Variable | `AZURE_SIGNING_PUBLISHER` | Publisher name exactly as on the certificate |

**No password or key is stored.** Azure trusts the short-lived identity GitHub gives a job of the `release` environment in this repository. Only `main` may use that environment, and `AZURE_SIGNING_ENDPOINT` is kept in it (**Settings → Environments → release**), so no other job sees it. The identity, `teamx-github-release`, has one right: Artifact Signing Certificate Profile Signer on the one certificate profile. A dry run from another branch therefore builds unsigned installers, and one on `main` signs them.

**Keep the publisher name.** An installed app takes an update only from the publisher its `app-update.yml` names. The release fails if the certificate and that file disagree. Once a signed version is out, every later one must be signed under the same name.

**An exportable `.pfx`** works if you already have one:

| Secret | Value |
| --- | --- |
| `WIN_CSC_LINK` | Base64 of the `.pfx` |
| `WIN_CSC_KEY_PASSWORD` | Its password |

If `AZURE_SIGNING_ENDPOINT` is set, Azure Trusted Signing is used.

### Linux

AppImage and `.deb` have no platform signature. Users verify them with `SHA256SUMS.txt` and the provenance attestation.

## Shipping unsigned on purpose

With no credentials, the signature gate fails the release. To ship unsigned anyway, set the repository variable `TEAMX_ALLOW_UNSIGNED_RELEASE` to `true`.

The run then passes with a warning, unless the signature of a Mac app is missing or broken: that always stops it. The release notes open with a bold **Unsigned build** notice. The notice names each unsigned platform and explains how to verify the download. Delete the variable once signing is set up.

## Dry run before a release

Run the workflow from **Actions → Release → Run workflow** on any branch, with "Create the draft release" off. It does everything except create the release:

- builds every platform
- checks the CSP
- runs the signature gate
- installs, launches and uninstalls on Windows and macOS
- boots the AppImage

Do this before each release. The release itself is the same run on `main` with "Create the draft release" on.
