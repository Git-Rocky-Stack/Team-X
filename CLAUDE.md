# CLAUDE.md


## Inheritance from parent repositories

This project lives under `Strategia-Enhanced-App/` and inherits rules from:

- `~/.claude/CLAUDE.md` — Rocky's global standards (Elite Partner, execution standards, UI/UX bar, security, code quality, blog diligence, SEO/GEO diligence, zero-corner-cutting mandate).
- `Strategia-Enhanced-App/CLAUDE.md` — workspace-level build commands and guidance.

**Zero-tolerance-no-cutting-corners applies here.** Every feature built to full spec, every role spec hand-written to F10 quality, every dashboard state (loading/empty/error/disabled) implemented, every platform tested. Full fidelity. Full effort. Every time.

## Design System

**Always read `DESIGN.md` before making any visual or UI decisions.** It is the canonical source of truth: the **Solid State** direction, adopted 2026-12-23 at Rocky's request. Four materials (plate, tray, glass, pad) decide type and colour; words instead of glyphs everywhere; cyan is what the app reports, amber is what you set, red is only fault or destruction; one lit key per view; two finishes with displays dark in both. Font choices, colours, spacing, materials and motion are defined there. Do not deviate without explicit user approval. In QA mode, flag any code that doesn't match DESIGN.md.

**Zero icons, glyphs, emoji and em dashes in anything the app shows.** Every surface composes from the console components (`components/console`) and the recipes in `globals.css`. The Command Console families (faceplate, well, cap, hex, stripe, stencil lamp tiles), the mission primitive library, the chooser-selection recipe with its tier variants, and the LED status-badge family are deleted. Do not reintroduce them; the design contract and cluster-sweep tests enforce their absence.

## Reusable visual primitives (in `apps/desktop/src/renderer/src/styles/globals.css`)

When you reach for an existing pattern, **use the existing class — do not reinvent it inline**. New visual primitives belong in `globals.css` (console recipes section), not scattered across feature files. The full recipe vocabulary (plate, tray, glass, pad, lamps, meters, digits) is documented in DESIGN.md.

- **`.brand-range`** — `<input type="range">` slider styling. A fader: recessed rail and machined thumb. Apply with `className="brand-range"` and nothing else.

## Key contacts

- **Project lead:** Rocky Elsalaymeh
- **Primary OS target:** Windows 11 (Phase 1–3); macOS + Linux (Phase 4)
- **Repo visibility:** open-source on commit #1, public GitHub release in Phase 4

## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool. When in doubt, invoke the skill. Process skills (brainstorming, debugging, planning) come **before** implementation — they decide *how* to approach the work.

**Always-on governance (these frame every session — apply them, don't wait to be asked):**
- `rockys-elite-partner` — the foundational operating mode (ownership, F10 quality, proactive excellence). Active by default.
- Zero-tolerance-no-cutting-corners + the Design system reminders above govern all renderer work.

**Core routing (gstack + superpowers):**
- New feature / behavior change / "let's build X" → `superpowers:brainstorming` first, then `superpowers:writing-plans`, then `superpowers:executing-plans`
- Any feature or bugfix implementation → `superpowers:test-driven-development` (TDD is the Phase-2+ default for this repo)
- Bug / test failure / unexpected behavior → `superpowers:systematic-debugging` (or `/investigate`) before proposing a fix
- Product ideas / scoping a phase → `/office-hours`; strategy/scope → `/plan-ceo-review`; architecture → `/plan-eng-review`; full review pipeline → `/autoplan`
- Design-system or plan-design review → `/design-consultation` or `/plan-design-review`; renderer visual polish → `/design-review`
- QA the running desktop app (renderer over the dev server) → `/qa` or report-only `/qa-only`
- Save / resume working context across sessions → `/context-save` · `/context-restore`

**Review wall (CR-7) — the mandatory gate order for every phase PR. Do not skip or reorder:**
1. **Stage 1 — CI** must be green (typecheck + Biome + ESLint + test ×3 OS + Electron E2E smoke + claim-evidence audit).
2. **Stage 2 — internal review** → `/review` on the diff (per-task spec + quality + subprocess-security pass). Force every finding to quote the code line that motivates it.
3. **Stage 3 — Codex (MANDATORY, only Rocky triggers)** → `dev-tools:codex-review` / `/codex`. Required because of the subprocess-spawn trust boundary. **Any HIGH/`[P1]` finding blocks merge.** Never self-clear this gate.
4. **Stage 4 — Rocky sign-off.**
5. **Stage 5 — `/ship` + release tag** is **release-only, NOT per-phase.** After Stage 4 a phase PR merges straight to `main`.

**Desktop-app reality (don't mis-route):**
- This is an **Electron desktop monorepo** (`apps/desktop` + `packages/*`), not a deployed website. There is no blog and no public web surface here, so `rockys-blog-diligence` and `rockys-seo-geo-diligence` do **not** apply to Team-X — they belong to the spoke sites under `Strategia-Enhanced-App/`.
- Releases ship via Actions → Release (`release.yml`, run on `main` with "Create the draft release" on) → draft GitHub Release → publishing it makes the `v*` tag (electron-updater). No local tag or signing key. `/ship` and `/land-and-deploy` operate on PRs + CI, not a hosting deploy.
- Web browsing, when needed → `/browse` (gstack), never the raw `mcp__claude-in-chrome__*` tools.
