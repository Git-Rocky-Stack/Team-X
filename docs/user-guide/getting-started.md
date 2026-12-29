# Getting Started

This guide walks you through installing Team-X and having your first conversation with an AI employee.

## Installation

### Download

Download the installer for your platform from the Team-X releases page:

- **Windows**: Run the `.exe` installer (NSIS). Follow the prompts.
- **macOS**: Open the `.dmg` and drag Team-X to Applications. macOS stops the first start: see [macOS does not open Team-X](./troubleshooting.md#macos-does-not-open-team-x).
- **Linux**: Run the `.AppImage` directly, or install the `.deb` package.

### From Source

If you prefer to build from source:

```bash
git clone https://github.com/Git-Rocky-Stack/Team-X.git
cd Team-X
pnpm install
pnpm dev
```

Requires Node.js 20+ and pnpm 9+.

## First Boot

When Team-X launches for the first time, it:

1. **Creates the local database**: a SQLite file in your app data directory
2. **Runs migrations**: sets up all tables (employees, tickets, meetings, vault, etc.)
3. **Seeds a starter company**: "Strategia-X" with a CEO and a Senior Fullstack Engineer
4. **Seeds provider templates**: Ollama (local) and Anthropic, both disabled by default

You'll see the Dashboard, with both employees in the **Team** rail on the right. The app is ready.

## Setting Up a Local LLM

Team-X is designed to work fully offline with local models. The recommended setup:

1. Install Ollama for your platform
2. Start the Ollama service:
   ```bash
   ollama serve
   ```
3. Pull a model:
   ```bash
   ollama pull llama3.1:8b
   ```
4. In Team-X, open **Settings > Providers** and check that **Ollama (Local)** is switched **on**

Team-X adds that provider at `http://localhost:11434` on first launch, already switched on. It does not search for Ollama: press **Test connection** to see whether it answers.

## Your First Conversation

1. Click an employee in the **Team** rail on the right (e.g., the CEO)
2. The **Chat Drawer** opens on the right
3. Type a message in the composer and press **Ctrl/Cmd+Enter**, or click **Send**
4. Watch the agent think and respond in real-time; you'll see the token stream as it generates

The agent's response is informed by its role specification. The CEO thinks strategically; the engineer thinks technically.

## The Interface

Team-X looks like a rack of hardware: metal panels, dark displays, and lamps. The **Light** key in the top bar switches between the dark finish (the default) and the light finish. Displays stay dark in both.

Status is a lamp with a plain word next to it, such as Working, Blocked, or Done:

| Lamp | Means |
|------|-------|
| Green | Finished or healthy |
| Amber | Waiting for a person |
| Blue | Live right now |
| Red | Something failed |
| Unlit | Idle, or nothing to report |
| Blinking | Needs you, and nobody has acknowledged it yet |

### Top Bar

From left to right:
- **Workspace switcher**: switch between AI organizations, create one, or open workspace settings
- **Goal**: the active goal; click it to open Goals (hidden in narrow windows)
- **Today**: today's spend; click it to open Telemetry (hidden in narrow windows)
- **Command**: opens the command palette
- **Copilot**: opens the Copilot drawer
- **Queue**: messages, tickets and reminders of the workspace that is open, with a count of what is new
- **Light**: switches the finish

### Left Rail

The left rail lists every view by name:

| Tab | Description |
|-----|-------------|
| Dashboard | Mission Control, timeline, stream, floor, commands, live queues, runtime signals, and telemetry snapshots |
| Autonomy | Approvals, budgets, routines, runtimes, artifacts, memory, operator access, agent self-improvement, benchmarks, and Doctor checks |
| Org | Org chart visualization and employee structure |
| Projects | Project cards, goals, linked tickets, target dates, schedule calendar, and progress tracking |
| Tickets | Kanban board, ticket detail, due dates, participants, attachments, comments, and ticket-thread discussion |
| Meetings | Meeting history and the "Call Meeting" action |
| Chat | Direct conversations, the thread roster, ticket-thread previews, agent conversations, and Copilot transcripts |
| Files | File vault with search, integrity checks, ticket attachments, and agent-created deliverables |
| Telemetry | Usage stats, cost analysis, provider breakdown |
| Audit | Append-only event log with filters and export |
| Models | Local GGUF models: library, downloads, endpoints, and runtime |
| Settings | Providers, agents, privacy, extensions, data, and app |
| User Guide | Role-based onboarding and deep links into live setup surfaces |

### Team Rail

The right rail shows:
- **Hire**: opens the hire dialog
- **Employee list**: who is on the team and what they are doing; click a name to open the chat
- **Threads**: opens the list of conversations without leaving your current view

### System Lamps

Five lamps sit at the bottom left: Queue, Models, Budget, Approvals, and Meetings. The first click on a blinking lamp acknowledges it. A click on any other lit lamp opens the view behind it. The bottom right shows loaded models, graphics memory, tokens, and your privacy tier.

### Dashboard Subviews

The Dashboard has 5 views, one per tab:
- **Mission Control**: operations-first view of runs, queues, commands, autonomy posture, and telemetry
- **Timeline**: chronological event feed
- **Stream**: live output from every working employee
- **Floor**: everyone by seniority, with what they are doing
- **Commands**: recent command-palette operations

## Your First Generated File

A new workspace starts on the **Safe** permission level, where employees write no files. First choose **Standard** in **Settings → Extensions → Extension permissions**.

Once a provider is set up too, you can ask an employee to create a concrete file deliverable from chat or a ticket. Team-X supports:

- Text deliverables: `.txt`, `.md`, `.csv`, `.json`, `.html`
- Office deliverables: `.docx`, `.xlsx`, `.pptx`
- Legacy Office wording: `.doc`, `.xls`, and `.ppt` requests are produced as modern `.docx`, `.xlsx`, and `.pptx` files

Generated files are written inside the employee workspace. When vault storage is available, Team-X also copies the file into **Files**, tags it as `agent-created`, records SHA256 metadata, and adds artifact provenance under **Autonomy > Artifacts**.

## Next Steps

- Hire more employees from the 57-role catalog.
- Create your first project with goals and tickets.
- Review the schedule calendar for deadlines and future agent wakeups.
- Review Files and generated deliverables.
- Add cloud providers for more powerful models.
- Review the Autonomy control plane before unattended runtime work.
- Set up backups to protect your data.
