<div align="center">

# Team-X

**Run an AI company. Not a prompt.**

[![CI](https://github.com/Git-Rocky-Stack/Team-X/actions/workflows/ci.yml/badge.svg)](https://github.com/Git-Rocky-Stack/Team-X/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-7%2C772-brightgreen.svg)](#testing)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey.svg)](#installation)

Open-source, privacy-first, local-first desktop app for running AI-agent organizations. You don't manage prompts or pipelines; you run a **company**: hire employees from a curated role library, build an org chart with real hierarchy, set goals, break them into projects, file tickets, schedule future work, watch the team work in real-time, chat with anyone on demand, and pull everyone into an all-hands meeting with one click.

[Download](#installation) | [Quick Start](docs/user-guide/getting-started/quick-start.md) | [User Guide](docs/user-guide/README.md) | [What's New](docs/user-guide/whats-new.md) | [Contributing](CONTRIBUTING.md) | [Changelog](CHANGELOG.md)

https://github.com/user-attachments/assets/8c9cdd07-4133-4e2a-b0fa-56c28b7b433c

*A real session: hire a VP of Engineering, set who reports to whom, open Tickets from the Ctrl+K command palette, file tickets with owners, and watch Mission Control as the team starts work.*

</div>

---

## What's new

**v3.7.1** holds back files that can hold passwords.

- **Of a file such as `.env`, `credentials.json` or `passwords.txt`, Team-X sends a model only the name**, with a ticket and from the search index. The name decides: [which names count](docs/user-guide/using-the-vault.md#files-that-can-hold-passwords).
- **A check for updates carries no number that belongs to your copy**, and a file you delete in Team-X is out of Retrieval at once.

**v3.7.0** makes the limits you set hold, and repairs API keys, updates, and the Mac app.

- **API keys can be saved again, and "Check for updates" works.** Both failed in v3.6.0. That version and older ones cannot fetch an update: download the new one by hand once.
- **macOS no longer calls the app damaged.** It still stops the first start, and you can allow it in System Settings.
- **Work goes only to the provider you chose.** When it is missing, off or without a key, the work stops and the message says why. If you chose none, Team-X takes Anthropic when that is on and has a key, and otherwise Ollama.
- **Local Only refuses the models that run on Ollama's servers**, and a lower limit stops a turn at its next request.
- **A new workspace starts on Safe**, and a new MCP server waits until you switch it on, unless **New extensions** is set to **Autonomous**.
- **Employees get the files attached to their ticket.** The names, and the text of the last four text files (about 1,200 tokens together), go to their provider or runtime.
- **The command palette sends nothing while you type.** `Enter` sends the command to be read, and `Enter` again runs it.

Full release notes: **[What's New](docs/user-guide/whats-new.md)** · installers: **[v3.7.1 release](https://github.com/Git-Rocky-Stack/Team-X/releases/tag/v3.7.1)**.

---

## Features

### The Org

- **57 curated F10 roles**: 55 user roles across 6 hierarchy levels (Officer, Senior Management, Management, Supervisor, Lead, IC) plus 2 hidden system roles, hand-written role specifications, not generic templates
- **Multi-company workspace**: run multiple AI organizations side-by-side, each with its own employees, goals, and settings
- **Org chart editor**: drag-to-rearrange reporting lines, promote, fire, set managers, edit employee profiles, see the full hierarchy at a glance
- **Hire dialog**: search all 55 roles, grouped by level, and set the manager in the same step

### The Live Cockpit

- **Mission Control dashboard**: five subviews: Mission Control (live runs, open and blocked work, approvals, queues, runtime heartbeats), Timeline (event feed), Stream (raw LLM output), Floor (employee activity grid), Commands (palette history with intent labels)
- **System lamps**: queue, models, budget, approvals and meetings each have a lamp in the status strip. A blinking lamp has not been acknowledged: the first press acknowledges it, the next opens what it reports
- **Goals and projects**: set company-level goals with auto-derived progress meters, create projects with lead / priority / target date, track everything on a status kanban
- **Schedule and calendar**: a team week view plus agenda: manual tasks and reminders alongside automatic ticket due dates, project targets, goal targets, overdue counters, and assigned agent wakeups
- **Ticket kanban**: 4-column board (Open, In Progress, Blocked, Done) with drag-to-move, a detail panel for participants / attachments / discussion / ticket memory, and automatic agent assignment
- **One-click meetings**: call an all-hands with selected attendees, interject mid-meeting, auto-generated minutes with action item extraction
- **Real-time telemetry**: company stats, daily usage charts, per-employee breakdown, cost analysis by provider and model with date range filtering plus Work / Agentic / Copilot run-kind filters

### The Solid State design system

Team-X looks like a piece of solid-state equipment, not a web page. [DESIGN.md](DESIGN.md) is the full specification:

- **Four materials**: brushed metal plates hold the controls, glass displays hold what the app reports, amber glass holds what you type or choose, and black keys do things. The material decides the typeface and the color
- **Words, never icons**: no icons, glyphs or emoji anywhere. Every state is a word beside a lamp, so no meaning rests on color alone
- **Colors with one meaning each**: green finished, amber waits for a person, red failed, blue live. One key per view is lit: the next step
- **Meters and digits show real data**: nothing glows, moves or counts for decoration
- **Two finishes**: black (the default) and silver, switched from the top bar. Displays stay dark in both, as they do on silver hardware

![Mission Control in the black finish](docs/media/mission-control-black.jpg)

![Mission Control in the silver finish](docs/media/mission-control-silver.jpg)

![The ticket board](docs/media/tickets-black.jpg)

### Autonomy control plane

A full operator console for governed autonomous work (the **Autonomy** tab, 10 subviews):

- **Doctor**: pre-flight health workflow: DB integrity, recovery readiness, runtime posture, secrets, provider/MCP health, budget blockers
- **Benchmarks**: replay deterministic autonomy scenarios and inspect pass rates, recovery timing, duplicate-work prevention, and spend
- **Runtime profiles & operations**: bind execution profiles (internal / local / external agents) to employees; watch live heartbeats and ticket checkouts
- **Routines**: recurring operating loops that materialize into explicit, auditable ticket runs
- **Budgets**: spend governance with warnings, hard caps, escalation thresholds, and a full ledger across company / employee / runtime / routine scopes
- **Approvals**: one unified decision inbox for authority, planner, budget, and routine decisions
- **Artifacts, Memory, Access, Improve**: runtime evidence, thread digests + resumable checkpoints, operator/sharing posture, and a self-improvement loop that opens deduped correction tickets from recent failure signals

### AI Runtime

- **9 LLM providers**: Ollama (local), Anthropic, OpenAI, Google Gemini, Groq, OpenRouter, Together AI, Fireworks AI, plus any OpenAI-compatible endpoint
- **Privacy tiers**: Local, Open-Source Cloud, Proprietary Cloud; filter which providers your agents can use
- **Adaptive runtime strategy**: Auto, Hybrid, Always-On, or Lean mode based on a live hardware profile (CPU cores, RAM, GPU, VRAM shown in Settings). GPU detection is native on all three platforms: `nvidia-smi`, then the Windows video controller list, on Windows, `system_profiler` on macOS (Apple Silicon reports its unified-memory GPU budget), and `nvidia-smi` with an `lspci` fallback on Linux
- **MCP tool calling**: agents use Model Context Protocol tools via a singleton host with connection pooling and `tools_allowed`/`tools_denied` enforcement
- **Skills & authority**: install skills from a local folder or GitHub URL, import MCP servers from templates or manual config, and govern everything through authority grants and per-employee permissions
- **Employee-to-employee messaging**: agents communicate with colleagues via built-in tools, forming collaborative workflows
- **Local GGUF models**: a **Models** tab with four panels: **Library** (add a `.gguf` file or watch a folder, rescan or stop watching it, per-model system prompt / chat template / advanced tuning, load and unload), **Discover** (search Hugging Face, browse a repo's files, queue resumable downloads that survive a pause or a quit), **Endpoints** (LM Studio / Ollama / llama-server / KoboldCPP / vLLM on your LAN, validated as local-network only and probed for reachability), and **Runtime** (GPU inventory across CUDA / ROCm / Vulkan / Metal / CPU, active backend, LRU pool capacity, bundled llama.cpp build). Per-model benchmarks record prompt-eval and generation throughput measured from llama-server's own timings, never an estimate. A GGUF model is not yet an agent provider; Ollama remains the local path for employees

### Intelligence Layer

- **RAG-grounded agent turns**: once you choose an embedding provider and model and restart Team-X, agent prompts are augmented with retrieved context from messages, meeting minutes, tickets, goals, projects and vault files via the `@team-x/intelligence` package. Until then nothing is looked up. From then on all of this goes to that provider, files with their names and text, and employees and the Copilot can get passages of any file in the workspace. Only files that can hold passwords stay out, such as `.env`, `credentials.json` and `secrets.yaml` (embeddings stored as BLOBs in SQLite and ranked in-process by cosine similarity: an exact per-company scan, or an IVF approximate index once a company holds 4,096 or more vectors; token-aware chunking with overlap, cosine-threshold gating, SHA256-dedup attribution blocks)
- **Enhanced AI subsystem**: semantic chunking for the RAG index (splits on headings, paragraphs and code fences instead of a blind character window), query expansion, long-term memory with LLM fact extraction and a cross-thread knowledge graph (both persisted in SQLite). It is active whenever RAG is enabled with an embedding provider, grounds Copilot answers through the `search_company_knowledge` tool, and remembers completed Copilot exchanges. Each is a toggle in Settings → Enhanced AI; the Copilot's own model writes the answer from that grounding and cites its sources
- **Natural-language command palette** (`Cmd+K`): 14 structured intents (hire / fire / promote / assign / create / close / reopen / project / goal / meeting / status / navigation / vault search) plus a `complex_request` fallback that hands off to the agentic loop. LLM-backed classifier with JSON-output retry, fuzzy entity resolution, FTS5 ticket lookup, destructive-action confirmation gate, last-20 command history
- **Agentic loop for complex questions**: ask free-form questions like *"why is the frontend team behind schedule?"* and get a grounded multi-paragraph answer citing specific tickets, employees, and events. Runs a ReAct-style loop on a hidden `system-agent` pseudo-employee, dispatches six read-only query tools, and terminates under hard step / token / wall-clock budgets (defaults 8 / 8000 / 120s, configurable in Settings → Agentic Loop)
- **Live step log + persisted thread**: the palette streams each loop step as a labeled card (plan → tool call → tool result → answer) with provider and token footer; full transcripts persist for later reference, and every run can be canceled mid-flight
- **Task Planner (write-side)**: Management-and-above agents can decompose projects into tickets, delegate subtasks with deterministic workload scoring, and review deliverables. Level-gated tool injection, an amber confirmation gate before any ticket is created, and four clamped guardrail settings in Settings → Task Planner
- **Copilot (proactive analyst)**: a hidden `system-copilot` employee analyzes the company on a 5-minute cadence (plus event triggers) and surfaces insights across five categories (`operational` / `cost` / `org` / `workflow` / `anomaly`) with three severities. Deterministic dedup, dismissal-feedback weight tuning (advisory by default, self-tuning opt-in), and zero phone-home: analysis runs on whatever provider you've configured
- **Copilot UI**: right-side drawer (`Cmd+Shift+K`, the Copilot key in the top bar, or the dashboard panel) with severity-sorted insight feed, category/severity filters, CSV/JSON export, action-suggestion buttons through the gated command pipeline, and an Ask-Copilot box that routes free-form questions through the agentic harness

### Ship-Ready

- **File vault + agent-created deliverables**: filesystem-backed blob storage with SHA256 integrity verification, FTS5 full-text search, ticket attachments, and employee-generated `txt` / `md` / `csv` / `json` / `html` / `docx` / `xlsx` / `pptx` outputs
- **One-click backup and restore**: the database and every vault file in one archive, checked against its manifest. A restore is prepared first and applied on the next start, before anything opens the database
- **Append-only audit log**: event timeline filtered by person, date and type, with CSV and JSON export of everything the filter matches
- **Workspace portability**: export a company as a template package, preview and import packages, share with a reviewed posture
- **Paperclip Import**: preview a Paperclip export folder (agents, runtimes, tickets, skills, unsupported adapters, missing secrets), save it as a `.teamx-package.json`, and review & import it through Portability; nothing is created until Portability commits it
- **Private Operator Access**: a read-only decision record of what a non-workstation device would be allowed to do in a workspace (Localhost / Tailscale / Hosted bridge), with every refusal and its reason; nothing opens a listener
- **In-app User Guide**: role-based onboarding (owner / operator / builder) with 25 sections, progress tracking, and deep links that jump straight into the referenced view or settings section
- **Cross-platform installers**: Windows (NSIS), macOS (DMG), Linux (AppImage + .deb) via electron-builder
- **User-triggered updates**: check for new versions from GitHub Releases on demand (zero phone-home)

---

## Installation

### Download

Grab the latest release for your platform from [GitHub Releases](https://github.com/Git-Rocky-Stack/Team-X/releases):

| Platform | File | Architecture |
|----------|------|--------------|
| Windows | `Team-X-x.x.x-Setup-x64.exe` / `Team-X-x.x.x-Setup-arm64.exe` | x64, arm64 |
| macOS | `Team-X-x.x.x-x64.dmg` / `Team-X-x.x.x-arm64.dmg` | x64 (Intel), arm64 (Apple Silicon) |
| Linux | `Team-X-x.x.x-x86_64.AppImage` / `Team-X-x.x.x-amd64.deb` | x64 |

> **Linux AppImage note:** v3.5.0 and later embed AppImage's static runtime, so the AppImage starts on a stock Ubuntu 22.04 / 24.04 desktop with no extra packages (#16). **v3.4.0 and earlier** need **FUSE 2** (`libfuse2`; `libfuse2t64` on Ubuntu 24.04; `fuse-libs` on Fedora); if one of those won't start, install that package or run `./Team-X-x.x.x-x86_64.AppImage --appimage-extract-and-run`. The `.deb` never needs FUSE and resolves its own dependencies (`sudo apt install ./Team-X-x.x.x-amd64.deb`).

> **Signing:** the Windows installers are code-signed from v3.6.0. Windows may still ask before the first run of a new release. The macOS apps have no Apple certificate yet, so macOS stops the first start: see [macOS does not open Team-X](docs/user-guide/troubleshooting.md#macos-does-not-open-team-x), also when it says that v3.6.0 is damaged. Check a download against the release's `SHA256SUMS.txt`; from v3.5.0 you can also verify its build provenance with `gh attestation verify <file> --repo Git-Rocky-Stack/Team-X`.

### From Source

```bash
# Prerequisites: Node.js 22.13+ (repo pins 22.22.2 via .nvmrc), pnpm 9+
git clone https://github.com/Git-Rocky-Stack/Team-X.git
cd Team-X
pnpm install
pnpm dev
```

### Local LLM Setup (Ollama)

Team-X works fully offline with local models. Install [Ollama](https://ollama.com), then:

```bash
ollama pull llama3.1:8b
OLLAMA_CONTEXT_LENGTH=16384 ollama serve
```

Launch Team-X. Its first launch adds an enabled **Ollama (Local)** provider at `http://localhost:11434`, so a running Ollama needs no further setup.

The context length matters. On most computers Ollama gives a model 4,096 tokens unless told otherwise, and an employee's instructions and tools take nearly all of them. [Give Ollama enough context](docs/user-guide/configuring-providers.md#give-ollama-enough-context) shows how to set it when Ollama starts by itself.

### Cloud Providers

Add any supported provider in **Settings > Providers**: enter your API key, test the connection, and toggle it on. Your keys are stored in the OS keychain (never in config files).

---

## Architecture

```
Team-X/
  apps/desktop/             Electron app
    src/main/               Main process (Node.js + TypeScript)
      db/                   SQLite + Drizzle ORM (48 migrations)
      ipc/                  Typed IPC handlers (237 channels, all open to the renderer)
      orchestrator/         Agent scheduler + event bus
      services/             Vault, backup, MCP host, providers, updater,
                            rag-indexer, command-service, agentic-loop,
                            copilot-analyzer, routine-service, budgets,
                            local-gguf (library / pool / runtime / endpoints /
                            hf-downloads / benchmarks), heartbeat
    src/preload/            Context-isolated bridge (TeamXApi)
    src/renderer/           React 19 + Tailwind + Radix on the Solid
                            State design system (DESIGN.md)
      components/console/   Plate, Glass, Readout, Meter, Lamp, LatchPad,
                            Segmented, Board, DetailSheet, ViewHeader
      features/             audit, autonomy, chat, command, copilot,
                            dashboard, hire, meetings, memory, models,
                            orgchart, projects, settings, telemetry, tickets,
                            user-guide, vault, workspace
      hooks/                React Query hooks
      store/                Zustand app store
    e2e/                    20 Playwright specs / 30 cases
  packages/
    shared-types/           IPC contract types, event types, entities
    role-schema/            Role-spec parser + renderer + pack signing
    provider-router/        LLM provider registry + streaming adapters
    telemetry-core/         Cost calculation utilities
    intelligence/           RAG (chunker, embedding, retriever),
                            NLU (classifier, entity resolver, slot filler),
                            agentic loop (ReAct scheduler, tool registry)
    local-gguf-runtime/     GPU probe, llama.cpp lifecycle, LRU pool,
                            GGUF parser, folder watcher, auto-tune
  role-packs/
    strategia-official/
      roles/                57 curated F10 roles across user + system levels
      roles/system/         Hidden system-agent + system-copilot role cards
```

### Key Design Decisions

- **Renderer is a pure view.** No direct LLM or MCP calls. Every interaction crosses the typed IPC bridge.
- **Orchestrator is the only scheduler.** Pause semantics (e.g., during meetings) are race-free because nothing dispatches without the orchestrator's consent.
- **MCP Host is a singleton.** One pool of connections shared across all agents, with no N-client sprawl.
- **Storage is SQLite + filesystem.** Metadata in SQLite, blobs on disk, SHA256 integrity. File blobs never go in the database.
- **Provider resolution is the single LLM gateway.** The provider factory and runtime-profile resolver enforce the privacy tier on every run; the provider router carries concurrency caps and cost tracking.
- **Events table is append-only.** Source of truth for the real-time dashboard and audit log.
- **The design system is law.** Every surface follows `DESIGN.md` (Solid State): four materials, two finishes, words instead of icons, and instruments that only show real data. A contract test fails the build on an icon, a glyph or a style off the scale.
- **Zero phone-home. Ever.** No telemetry, no analytics, no auto-update checks. Updates are explicitly user-triggered.
- **Secrets live in the OS keychain** via keytar. Never in config files.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Desktop shell | Electron 44 |
| Build | electron-vite + electron-builder |
| Main process | Node.js 22 + TypeScript (strict) |
| Renderer | React 19 + TypeScript + Tailwind CSS + Radix |
| Design system | Solid State (`DESIGN.md`): Segoe UI on metal and Cascadia Mono on displays, with Selawik bundled where Segoe is missing |
| State management | Zustand + React Query |
| LLM integration | Vercel AI SDK + provider packages |
| Agent framework | Custom orchestrator (not LangChain/CrewAI) |
| MCP | @modelcontextprotocol/sdk |
| Local models | Ollama as the local agent provider; native GGUF via `@team-x/local-gguf-runtime` (llama.cpp `b9371`) and the Models tab |
| Database | better-sqlite3 + Drizzle ORM (48 migrations) |
| Full-text search | SQLite FTS5 |
| Secrets | keytar (OS keychain) |
| Package manager | pnpm workspaces |
| Lint / format | Biome + ESLint |
| Unit tests | Vitest (7,772 tests / 498 files) |
| E2E tests | Playwright (20 specs / 30 cases) |
| CI | GitHub Actions (Ubuntu + macOS + Windows + Electron E2E smoke) |

---

## Documentation

Team-X includes comprehensive documentation across 141 files:

### Getting Started
- **[Quick Start Guide](docs/user-guide/getting-started/quick-start.md)**: 15-minute setup walkthrough for new users
- **[Getting Started](docs/user-guide/getting-started.md)**: first company, first hire, first ticket
- **[Comprehensive User Guide](docs/user-guide/comprehensive-user-guide.md)**: complete product documentation
- **In-app User Guide**: role-based onboarding with progress tracking, built into the app (left rail → User Guide)

### Reference
- **[FAQ](docs/user-guide/faq.md)**: frequently asked questions
- **[Troubleshooting](docs/user-guide/troubleshooting.md)**: common issues and solutions
- **[Glossary](docs/user-guide/glossary.md)**: term reference
- **[Keyboard Shortcuts](docs/user-guide/keyboard-shortcuts.md)**: the real shortcut surface
- **[Command Palette Reference](docs/user-guide/cli-reference.md)**: every palette command (Team-X has no command-line tool)

### Real-World Scenarios
- **[Product Development Lifecycle](docs/user-guide/scenarios/01-product-development-lifecycle.md)**: complete product workflow
- **[Cost Optimization Playbook](docs/user-guide/scenarios/02-cost-optimization-playbook.md)**: budget management
- **[Failure Recovery Workflows](docs/user-guide/scenarios/03-failure-recovery-workflows.md)**: Copilot-guided recovery
- **[Cross-Functional Collaboration](docs/user-guide/scenarios/04-cross-functional-collaboration.md)**: team coordination
- **[Autonomous Routine Governance](docs/user-guide/scenarios/05-autonomous-routine-governance.md)**: routine automation
- **[Multi-Workspace Operations](docs/user-guide/scenarios/06-multi-workspace-operations.md)**: multi-client workflows
- **[Shift Handoff Playbook](docs/user-guide/scenarios/07-shift-handoff-playbook.md)**: operator transitions

### Templates
- **[Templates](docs/user-guide/templates/README.md)**: handoff documents, meeting agendas, ticket templates, routine templates

### Developer
- **[Developer Reference](docs/developer-guide/api-reference.md)**: architecture, MCP server development, role pack format, internal IPC surface
- **[Integration Guide](docs/developer-guide/integration-guide.md)**: providers, MCP servers, and extension points
- **[Dependency Upgrade Program](docs/developer-guide/dependency-upgrade-program.md)**: the audit gate, accepted exceptions, and the order of the remaining major upgrades
- **[Release Signing](docs/developer-guide/release-signing.md)**: signing credentials, the signature gate, install smoke tests, provenance, and dry runs
- **[Branch Governance](docs/developer-guide/governance.md)**: the `main` and release-tag rulesets, the review wall, break-glass, and signed tags
- **[Architecture](ARCHITECTURE.md)** · **[API Endpoints](API_ENDPOINTS.md)** · **[Database Schema](DATABASE_SCHEMA.md)** · **[Design System](DESIGN.md)**

### Advanced
- **[Migration Guide](docs/user-guide/migration-guide.md)**: switching from other tools
- **[Accessibility Guide](docs/user-guide/accessibility-guide.md)**: WCAG 2.1 compliance documentation

### AI Discovery
- **[llms.txt](docs/llms.txt)**: AI-optimized documentation index for LLM consumption
- **[long-llms.txt](docs/long-llms.txt)**: extended AI reference with comprehensive details

---

## Development

```bash
# Install dependencies
pnpm install

# Start dev server with HMR
pnpm dev

# Run unit tests
pnpm test

# Run E2E tests (builds first)
pnpm -F @team-x/desktop test:e2e

# Typecheck all workspaces
pnpm typecheck

# Lint + format
pnpm lint
pnpm format
```

### Building Installers

```bash
pnpm dist          # Current platform
pnpm dist:win      # Windows NSIS (x64 + arm64)
pnpm dist:mac      # macOS DMG (x64 + arm64)
pnpm dist:linux    # Linux AppImage + .deb (x64)
```

### Database Migrations

```bash
pnpm -F @team-x/desktop exec drizzle-kit generate --name <snake_case_name>
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full development guide.

---

## Testing

Team-X ships with **7,772 unit tests** across 498 files and **20 Playwright E2E specs** (30 cases):

| Spec | Coverage |
|------|----------|
| `smoke.spec.ts` | Boot, render employees, chat round-trip |
| `ticket-flow.spec.ts` | Create ticket, assign, agent reply |
| `meeting-flow.spec.ts` | Call meeting, interject, end, verify minutes |
| `vault-backup.spec.ts` | Vault upload, integrity check, backup create and restore |
| `rag-flow.spec.ts` | RAG retrieval and attribution in agent turns |
| `command-palette.spec.ts` | Cmd+K intent classification, destructive gate, history |
| `agentic-loop.spec.ts` | Complex-request agentic loop, step log, persisted thread |
| `task-planner.spec.ts` | Write-side planner, amber confirmation gate, decompose → delegate round-trip |
| `copilot-service.spec.ts` | Periodic analyzer tick, insight dedup, dismiss, ask-the-copilot, gate regression guards |
| `copilot-ui.spec.ts` | Copilot key in the top bar, drawer + insight card, dismiss optimistic update, `Cmd+Shift+K` shortcut |
| `copilot-feedback.spec.ts` | Dismissal feedback, advisory weight suggestion, audit event, Settings weight display |
| `copilot-insight-export.spec.ts` | Sidebar category filter, company-scope JSON export, all-company CSV export |
| `phase-5-integration.spec.ts` | Cross-milestone stitch: RAG indexing, palette round-trip, write-side gate, copilot tick |
| `phase-6-integration.spec.ts` | Planner role-fit outcome, feedback apply, run-kind telemetry filters, local JSON export |
| `workspace-switcher.spec.ts` | Multi-company switcher, create/settings/archive/delete lifecycle, hire flow |
| `org-chart.spec.ts` | Org chart read-side, drag reporting-line reassignment, cycle rejection, promote/fire |
| `telemetry-kind-filter.spec.ts` | Per-kind telemetry totals for All, Copilot, and Work run buckets |
| `local-gguf-loading.spec.ts` | Local GGUF runtime settings, GPU inventory, pool status round-trips |
| `local-gguf-network-share-resilience.spec.ts` | Watch-folder disconnect/reconnect resilience over network shares |
| `security-boundary.spec.ts` | Strict packaged CSP, blocked inline script, navigation and `window.open` refused, foreign-page IPC refused |

All E2E specs run against a canned test-mode provider: no Ollama, no API keys, no network.

```bash
pnpm test              # Unit tests
pnpm -F @team-x/desktop test:e2e   # E2E (full build + Playwright)
```

---

## Privacy

Team-X is built with a privacy-first posture:

- **Local-first by default.** Runs entirely on local models (Ollama) with no cloud dependency.
- **Zero phone-home.** No analytics, no telemetry, no crash reporting, no auto-update checks.
- **OS keychain for secrets.** API keys are stored in the system keychain via keytar, never in plaintext config files.
- **Enforced privacy tiers.** Choose which provider tiers (local, open-source cloud, proprietary cloud) may be used. Every model call and external runtime is checked; a provider you chose that is above the tier is refused with a reason, never silently swapped. From v3.7.0 on, Local Only also refuses the models that Ollama runs on its own servers, such as `gpt-oss:120b-cloud`.
- **Your data stays yours.** All data lives in a local SQLite database and filesystem vault on your machine.

---

## Contributing

We welcome contributions. See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, PR guidelines, coding standards, and the role-pack contribution guide.

---

## License

[MIT](LICENSE) &copy; 2026 [Rocky Elsalaymeh](https://github.com/strategia-x)
