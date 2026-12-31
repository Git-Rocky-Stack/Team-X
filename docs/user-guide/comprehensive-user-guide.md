# Team-X User Guide

**Your AI-Powered Workforce, Running Locally**

---

## Welcome to Team-X

Team-X is a revolutionary approach to work: an AI-powered workforce that lives entirely on your machine. Hire synthetic employees with hand-crafted F10 role specifications, assign them work through tickets and projects, and watch them execute tasks using your chosen LLM providers, all with complete privacy, auditability, and control.

This guide will take you from first launch to a fully operational AI workforce.

---

## Table of Contents

1. [Getting Started](#1-getting-started)
2. [Understanding Team-X](#2-understanding-team-x)
3. [Workspaces & Companies](#3-workspaces--companies)
4. [Hiring & Managing Employees](#4-hiring--managing-employees)
5. [Mission Control Dashboard](#5-mission-control-dashboard)
6. [Command Palette](#6-command-palette)
7. [Tickets & Work Management](#7-tickets--work-management)
8. [Projects, Goals & Schedule](#8-projects-goals--schedule)
9. [Chat & Conversations](#9-chat--conversations)
10. [Meetings & Collaboration](#10-meetings--collaboration)
11. [Files & Deliverables](#11-files--deliverables)
12. [Copilot: Proactive Intelligence](#12-copilot-proactive-intelligence)
13. [Autonomy Control Plane](#13-autonomy-control-plane)
14. [Extensions: Skills & MCPs](#14-extensions-skills--mcps)
15. [Settings & Configuration](#15-settings--configuration)
16. [Telemetry & Costs](#16-telemetry--costs)
17. [Audit Trail](#17-audit-trail)
18. [Troubleshooting](#18-troubleshooting)
19. [Best Practices](#19-best-practices)
20. [Keyboard Shortcuts](#20-keyboard-shortcuts)

---

## 1. Getting Started

### First Launch

When Team-X starts for the first time, it automatically:

1. Creates your local database (SQLite)
2. Sets up all required tables
3. Seeds a starter workspace ("Strategia-X") with a CEO and Senior Fullstack Engineer
4. Configures provider templates (Ollama and Anthropic, both disabled by default)

You'll immediately see the Dashboard, with both employees in the **Team** rail on the right.

### The 5-Minute Quickstart

**Step 1: Configure a Provider (2 min)**

1. Click **Settings** in the left rail; it opens on the **Providers** tab
2. Switch **Ollama** on (if you have Ollama installed locally)
   - Team-X adds **Ollama (Local)** at `http://localhost:11434` on first launch, already switched on. It does not search for Ollama: press **Test connection** to see whether it answers
   - Or click **Add provider** for **Anthropic**, **OpenAI**, **Google**, **Groq**, or another cloud provider, and switch it on
3. Click **Configure**, then **Test connection**
4. Your API key is stored in your OS keychain, never in plain text

**Step 2: Start Your First Conversation (1 min)**

1. In the **Team** rail on the right, click an employee (CEO or Senior Fullstack Engineer)
2. The **Chat Drawer** slides open from the right
3. Type your first message in the composer:
   - Try: *"What is our mission?"* or *"What can you help me build?"*
4. Press **Ctrl+Enter** (Windows/Linux) or **Cmd+Enter** (Mac) to send
5. Watch the response stream in real-time, token-by-token

**Step 3: Create Your First Ticket (2 min)**

1. Press **Ctrl+K** (or **Cmd+K** on Mac) to open the Command Palette
2. Type: *"File a ticket to document the user authentication system"*
3. Press **Enter**. The palette shows what it understood, with a **Ready** lamp
4. Press **Enter** again to run it
5. Once the ticket is assigned, the employee picks it up and begins work

That's it! You now have:
- A live AI workforce
- Working tickets
- Full audit trail
- Complete privacy control

---

## 2. Understanding Team-X

### The Core Concept

Team-X treats AI agents like **employees**, not chatbots. Each employee:

- Has a **role specification** written by human practitioners
- **Thinks and acts** according to their role's expertise
- **Owns work** through tickets, projects, and goals
- **Collaborates** with other employees through meetings and chat threads
- **Respects boundaries** through privacy tiers and authority controls

### What Makes Team-X Different

| Traditional AI Tools | Team-X |
|---------------------|---------|
| Chat with an AI | Hire an entire workforce |
| One-off prompts | Durable tickets and projects |
| No organization | Full org chart with hierarchy |
| What happens in the chat | Everything is audited |
| Cloud-only | Local-first: your data is stored on your computer, and a cloud provider you choose receives the prompts and context sent to it |
| Generic assistants | Role-specialized experts |

### The Architecture

```
┌─────────────────────────────────────────────────────────────┐
│ Workspace | Goal | Today | Command | Copilot | Queue | Light│
├─────────────┬─────────────────────────────────┬─────────────┤
│ Dashboard   │                                 │ Team   Hire │
│ Autonomy    │                                 │             │
│ Org         │                                 │ Employees   │
│ Projects    │                                 │ and what    │
│ Tickets     │        The open view            │ they are    │
│ Meetings    │                                 │ doing       │
│ Chat        │                                 │             │
│ Files ...   │                                 │             │
│ User Guide  │                                 │ Threads     │
├─────────────┴─────────────────────────────────┴─────────────┤
│ System lamps                 Models | VRAM | Tokens | Privacy│
└─────────────────────────────────────────────────────────────┘
```

### Key Principles

1. **Local-First**: Your data lives on your machine. No phone-home, no telemetry, no cloud sync unless you explicitly enable it.
2. **Everything is Audited**: Every action, every token, every cost is recorded in the audit log.
3. **Explicit Authority**: Nothing happens without your approval. Destructive actions require confirmation.
4. **Declarative Work**: You declare what needs doing (tickets, goals); employees figure out how.
5. **Role Fidelity**: Each employee has genuine expertise encoded by practitioners, not generic AI behavior.

---

## 3. Workspaces & Companies

### What is a Workspace?

A **workspace** holds one company. It is an isolated operational environment. Each workspace has:

- Its own employee roster
- Separate tickets and projects
- Independent goals and meetings
- Unique settings and configurations
- Isolated audit trail

### Managing Workspaces

**Creating a New Workspace:**

1. Click the workspace switcher in the top bar (shows current workspace name)
2. Click **Create workspace**
3. Enter:
   - **Start with**: A blank workspace, or a template you have saved
   - **Workspace name**: Display name
   - **Slug**: Short identifier used in file names (e.g., `my-project`)
   - **Finish**: Dark or Light (blank workspaces only)
4. Click **Create workspace**

A new workspace starts on the **Safe** permission level. Employees may read Documents, but nobody writes files or has the shell or git. When their work needs that, choose **Standard** in **Settings → Extensions → Extension permissions**. See [Authority Grants](#authority-grants).

Team-X automatically bootstraps two system agents in each workspace:
- **system-agent**: Handles complex reasoning questions
- **system-copilot**: Provides proactive insights

**Switching Between Workspaces:**

Use the workspace switcher in the top bar. Each workspace maintains complete isolation.

**Archiving and Deleting:**

Both are in workspace settings, and both ask first:

- **Archive**: Takes the workspace off the list. Click **Archive**, then **Archive workspace**. Its data stays on this computer, and its routines stop. **Restore** under **Settings → Data → Archived workspaces** brings it back. Messages that wait for an answer are dropped, and the chat says so. A schedule entry or a routine whose time comes before you restore the workspace does not start. An answer that is being written is finished. After the restore, send the message again or give the entry a new time.
- **Delete**: Permanently removes the workspace and all associated data. You type the workspace name to confirm

### Workspace Settings

Open them from the workspace switcher: click **Workspace settings**.

Configure:
- Name and slug
- Icon, and the dark or light finish
- Default provider: runs everyone who has no provider in their own profile. If it cannot be used, their work stops and says why. See [When a provider you chose cannot be used](./configuring-providers.md#when-a-provider-you-chose-cannot-be-used)

---

## 4. Hiring & Managing Employees

### The Role Catalog

Team-X ships with **57 curated role specifications** across 6 hierarchy levels:

| Level | Count | Examples |
|-------|-------|----------|
| **Officer** | 5 | CEO, CTO, CFO, COO, CMO |
| **Senior Management** | 7 | VP Engineering, VP Product, VP Sales |
| **Management** | 8 | Engineering Manager, Product Manager, Design Manager |
| **Supervisor** | 5 | Team Supervisor, QA Supervisor |
| **Lead** | 5 | Tech Lead, Design Lead, Data Lead |
| **Individual Contributor** | 25 | Senior Fullstack Engineer, Frontend Developer, Data Scientist, UX Researcher |

Each role is hand-written by practitioners, not LLM-generated.

### Hiring an Employee

**Via the Hire Dialog:**

1. Click **Hire** at the top of the **Team** rail on the right
2. Browse or search the role catalog; roles are grouped by seniority
3. Click a role to select it
4. Change the **Employee name** if you like
5. Choose who they report to in **Reports to** (optional)
6. Click **Confirm Hire**

**Via Command Palette:**

1. Press **Ctrl+K** / **Cmd+K**
2. Type: *"Hire a Senior Backend Engineer"*
3. Follow the prompts

### What Happens When You Hire

- A new employee record is created
- They appear in the org chart under their manager
- Their role specification is rendered with company context
- They're immediately available for work assignment
- An audit event logs the hire

### The Org Chart

Open **Org** in the left rail to see the full hierarchy:

- Employees are displayed in an indented tree
- Drag an employee onto a new manager to change the reporting line
- The org chart prevents cycles (you can't make someone report to their subordinate)
- A manager must be more senior than the people who report to them. The CEO can manage anyone, other officers included

### Employee Actions

**Promoting an Employee:**

1. In the org chart, click the employee to show their actions
2. Click **Promote**
3. Choose the **New role** and click **Confirm promote**
4. Their role specification, level, and system prompt update

**Changing Manager:**

1. In the org chart, click the employee to show their actions
2. Pick a manager from the **Reports to** list
3. Org chart updates immediately

**Firing an Employee:**

1. In the org chart, click the employee to show their actions
2. Click **Fire**, then type the employee's name to confirm
3. Their name stays on the work they finished, their conversations and their costs
4. Their open tickets, projects, planned items and routines lose their owner, work waiting for them stops, and their reports move up to their manager

### Employee Profiles

Each employee has:
- **Name and Title**: Their identity in the org
- **Role Specification**: The system prompt that guides their behavior
- **Status**: Idle, Working, Blocked, or Error
- **Live Activity**: What they're working on right now
- **Telemetry**: Tokens used, cost incurred, latency

---

## 5. Mission Control Dashboard

**Purpose:** Mission Control is the operational heart of Team-X, your real-time view into everything happening across your AI workforce. It answers "What's happening right now?" and "What needs my attention?" in a single glance.

### When to Use Mission Control

Mission Control is designed for **daily operations**, not configuration or governance. Use it to:

- **Start your day**: See what completed overnight, what's blocked, and where cost is accumulating
- **Monitor active work**: Watch agentic loops progress, observe runtime health, spot queue pressure
- **Diagnose issues**: Identify which employee is stuck, which run failed, which routine didn't materialize
- **End your day**: Verify work settled, no unexpected spend, no silent failures

**Contrast with other views:**
- **Tickets**: Deep dive into specific work items
- **Autonomy**: Governance, budgets, approvals, runtime posture
- **Telemetry**: Historical cost and usage analysis
- **Mission Control**: Live operational pulse

---

## Accessing Mission Control

Click **Dashboard** in the left rail. Mission Control is the default view.

**Keyboard shortcut:** Press `Cmd/Ctrl+K` to open the command palette, then run `/show dashboard` to jump directly to Mission Control.

---

## Dashboard Layout

```
┌─────────────────────────────────────────────────────────────────────┐
│  Metrics row                                                        │
│  Live runs | Open work | Blocked | Approvals                        │
├─────────────────────────────────────────────────────────────────────┤
│  Employee queues                     │  Agent runs                  │
│  Employee      Open Active Block Done│  Label, phase, steps,        │
│  CEO              4      0     0    2│  tokens, cost, duration      │
│  SWE  Working     0      3     0    1│  Running / Done / Failed     │
├─────────────────────────────────────────────────────────────────────┤
│  External runtimes                                                  │
├─────────────────────────────────────────────────────────────────────┤
│  Copilot insights                    │  Recent commands             │
├─────────────────────────────────────────────────────────────────────┤
│  Proactive controls                  │  Telemetry, all time         │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Hero Metrics Row

The top row shows four live metrics. They update as work progresses. Click a metric to open the view behind it.

### Metric Breakdown

| Metric | What It Shows | Healthy Range | When to Worry |
|--------|--------------|---------------|---------------|
| **Live runs** | Everything running now: employees at work, plus commands, plans and Copilot questions | 0-5 for small orgs | Sustained >10 indicates heavy concurrent work |
| **Open work** | Unfinished tickets across all employees | < 5x employee count | Sustained >10x = hire more or reassign |
| **Blocked** | Tickets in blocked status awaiting resolution | < 10% of active tickets | Rising blockage = dependency or authority issue |
| **Approvals** | Approvals waiting on you, or the number of budget alerts | 0 | Anything above 0 is waiting for a decision |

Three related numbers are elsewhere. **Working**, at the top of the Team rail, counts employees who are busy right now. The **External runtimes** panel lists runtime sessions. **Today**, in the top bar, is today's spend; click it to open Telemetry.

### Reading the Metrics Together

**Scenario 1: Healthy Execution**
```
Live runs: 2  | Team rail: Working 3 of 8
Open work: 12  | Blocked: 0  | Today: $0.47
```
→ Work is flowing, no blockages, cost is reasonable. No action needed.

**Scenario 2: Queue Saturation**
```
Live runs: 0  | Team rail: Working 1 of 8
Open work: 47  | Blocked: 12  | Today: $0.12
```
→ Employees stuck, queue not moving. Check: (1) Provider enabled? (2) Blocked tickets clearing? (3) Employee status errors?

**Scenario 3: Spend Spike**
```
Live runs: 8  | Team rail: Working 7 of 8
Open work: 23  | Blocked: 2  | Today: $14.82
```
→ Heavy concurrent execution driving cost. Decide: (1) Let it run if urgent? (2) Throttle concurrency in Settings? (3) Check budget caps?

---

## Primary Panels

Mission Control's two main panels can be shown or hidden independently.

### Agent Runs Panel

Shows recent agentic loop executions with live status updates.

#### What You See Per Run

| Field | Meaning | Why It Matters |
|-------|---------|----------------|
| **Label** | Short description of what the run is doing | Quick identification without opening threads |
| **Status** | A lamp reading Running, Done, Failed or Stopped | Know at a glance if intervention is needed |
| **Step Count** | Number of ReAct loops executed (plan → tool → observe) | Progress indicator; high counts may need budget tuning |
| **Tokens** | Cumulative prompt + completion tokens used | Cost attribution; sudden spikes indicate problems |
| **Cost** | Estimated spend for this run (based on provider pricing) | Budget monitoring; catch expensive queries early |
| **Duration** | Wall-clock time the run took | Performance monitoring; hangs need investigation |

#### Interpreting Run States

**Running (blue lamp)**
- Normal: Steps incrementing, duration increasing gradually
- Abnormal: Stuck on same step for >60 seconds → possible provider hang or malformed tool call

**Done (green lamp)**
- Review cost and token count; if unusually high, check the thread for what happened

**Failed (red lamp)**
- The row shows the reason in place of the run's numbers
- Common reasons:
  - **Reached the limit of steps per run**, or of tokens: raise it in Settings → Agents → Run limits
  - **Reached the time limit per run**: check how fast the provider answers, or raise the limit
  - `provider_error`: API failure → test connection in Settings → Providers
  - `tool_error`: Repo or tool implementation issue → check console, file bug

**Stopped (unlit lamp)**
- Somebody pressed **Stop**, or Team-X was closed. Nothing went wrong

#### Click Behavior

Click any run to:
1. **Open the full thread transcript** in the chat drawer
2. **Inspect each step**: plan cards, tool calls, tool results, final answer
3. **Copy the grounded answer** for reuse in tickets, docs, or chat
4. **Review cost attribution** for spend analysis

### Employee Queues Panel

A table of ticket counts per employee, with what each one is doing right now.

#### What You See Per Employee

| Element | Meaning |
|---------|---------|
| **Employee** | Name, and the title or current activity below it |
| **Status lamp** | Working, Blocked or Error; an idle employee has no lamp |
| **Open, Active, Blocked, Done** | Ticket counts, one column each |
| **Chat** | Opens the conversation with this employee |

#### Reading the Queue Counts

Each row shows four counts, left to right:

```
Open: ████████ (8)     InProgress: ███ (3)     Blocked: █ (1)     Done: ██████ (6)
```

**Healthy queue distribution:**
- Open: 30-50% of the total (room to accept work)
- Active: 20-40% (active execution)
- Blocked: < 10% (dependencies resolving)
- Done: 10-30% (completion flowing)

**Warning signs:**
- Open only: the employee is not picking up work. Check provider, status, or availability
- Blocked only: the employee or workspace has stalled. Investigate the root cause
- High Done count: work is completing but may not be getting reviewed

#### Status Lamp Meanings

A lamp with a word beside it shows live activity. The same words are used in the team rail and on the Floor:

| Lamp | State | Typical Cause | Action |
|------|-------|---------------|--------|
| **Working** (blue) | Live | Employee is thinking, streaming, or calling a tool | None (work in progress) |
| **Blocked** (amber) | Waiting for a person | A ticket assigned to the employee is blocked | Open the ticket and see what it waits for. The lamp goes when none of their tickets is blocked |
| **Error** (red) | Fault | The last turn failed: the provider is missing, has no key or did not answer, or a run broke off | Read the reason in the conversation or the Audit view, and fix it. The lamp goes when the employee's next turn starts, and stays until then, also after a restart |
| **Idle** (unlit; left out of lists) | Resting | No active work, provider available, queue may be empty or employee unassigned | Normal if queue empty; assign tickets if employee should be working |

When several are true, the lamp shows the first of these: Working, Error, Blocked. A turn that you stopped is no error, and neither is one that a pause or a budget holds back.

#### Quick Actions

- **Chat**, at the end of a row: opens the 1:1 conversation with this employee
- **Tickets**, in the panel title: opens the ticket board

---

## Secondary Panels

Below the main panels sit External runtimes, Copilot insights, Recent commands, the proactive controls, and Telemetry. They are always shown.

### Copilot Insights

Shows recent proactive insights from the Copilot analyzer. Each insight card displays:

| Field | Meaning |
|-------|---------|
| **Category** | Operational / Cost / Org / Workflow / Anomaly |
| **Severity** | Info / Warning / Critical |
| **Summary** | One-line finding |
| **Evidence** | Count of events, tickets, or employees affected |
| **Timestamp** | When Copilot surfaced this insight |

**Best practice:** Review Copilot Insights at start and end of each session. Dismiss stale insights, investigate critical ones, and use "Ask Copilot" to dig deeper.

### Recent Commands

Shows the last 5 command-palette operations with:

| Field | Meaning |
|-------|---------|
| **Input** | What you typed |
| **Intent** | What the palette took it to mean |
| **Time** | When it ran |

**Use case:** Quick audit of recent activity. Click **Full log** to open the Commands subview, which also shows whether each command worked.

### Telemetry Snapshot

All-time totals for the workspace:

| Metric | Display |
|--------|---------|
| **Runs** | Completed runs |
| **Tokens** | Tokens used |
| **Average latency** | Mean time per run |
| **Spend** | Total cost |

Click **Telemetry** in the panel title for full analytics.

---

## Dashboard Actions

### Toggle Panel Visibility

| Button | Effect |
|--------|--------|
| **Queues** | Show or hide the Employee queues panel |
| **Agent runs** | Show or hide the Agent runs panel |
| **Reset** | Show both panels again; appears once you have changed the layout |

**Tip:** Hide Agent Runs when queue management is your focus. Hide Queues when monitoring agentic execution is your focus.

### Quick Access Buttons

| Button | Destination | Use When |
|--------|-------------|----------|
| **Tickets** (Employee queues) | Tickets view | You need to create, reassign, or close work |
| **Commands** (Agent runs), **Full log** (Recent commands) | Dashboard → Commands subview | Reviewing recent commands |
| **Telemetry** (Telemetry, all time) | Telemetry view | Analyzing spend patterns or employee activity |
| **Runtimes** (External runtimes) | Autonomy → Runtimes | Checking runtime sessions |

---

## Dashboard Subviews

The Dashboard has 5 subviews. Switch with the tabs at the top of the view.

### 1. Mission Control (Default)

Live operations with Agent Runs and Employee Queues panels. Use this as your daily home base.

### 2. Timeline

Chronological event feed showing every action in reverse-chronological order:

- Chat messages
- Ticket status changes
- Meeting events
- Command executions
- Agentic run completions
- Authority changes

**Use cases:**
- "What happened while I was away?"
- "Why is this ticket blocked?" (Walk backward from current state)
- "Which routine ran last night?"

### 3. Stream

Live output from every working employee, side by side. Each pane shows the end of the reply as it is written, and a **Chat** button that opens the full conversation. Idle employees are not shown.

**Use cases:**
- Debugging agentic loops
- Watching runtime behavior during development
- Verifying provider output quality

**Caution:** Stream is high-volume and technical. Use Mission Control (default) for operational awareness; use Stream for deep debugging.

### 4. Floor

Everyone in the workspace, grouped by seniority. Each desk shows:

- Name and title
- A status lamp with its word: Working, Error, Blocked or Idle

Click a desk to open that employee's chat.

**Use cases:**
- "Who's doing what right now?" (at a glance)
- Visual scan of team activity

### 5. Commands

The last 10 commands run in the workspace. Shows:

- What was typed, what it was taken to mean, and who ran it
- A lamp reading Done or Failed

Click a command to copy its text. Older commands are in the Audit view.

**Use cases:**
- Audit trail of natural-language commands
- Copying a command to run it again

---

## Monitoring Rhythms

### Start-of-Day Checklist

Use Mission Control to orient yourself at session start:

1. **Check Hero Metrics**
   - [ ] Any failed runs overnight? (review errors, check provider health)
   - [ ] Blocked work elevated? (investigate dependencies)
   - [ ] Cost within expected range? (verify no unexpected spend)

2. **Review Employee Queues**
   - [ ] Any employees in Error state? (red lamp → investigate)
   - [ ] Any employees with all-Open queues? (may need assignment or capacity review)
   - [ ] Any employees with all-Blocked queues? (dependency resolution needed)

3. **Scan Copilot Insights**
   - [ ] Critical severity items? (address first)
   - [ ] Warranted warnings? (assess and prioritize)
   - [ ] Dismiss stale insights to reduce noise

4. **Check Recent Commands**
   - [ ] Any unexpected commands executed? (verify authorization)
   - [ ] Any failed commands? (re-run or investigate)

### End-of-Day Checklist

Before closing Team-X:

1. **Verify Work Settlement**
   - [ ] In-progress tickets appropriately paused or handed off?
   - [ ] No stuck runs (hours-old "Running" status)?
   - [ ] Failed runs reviewed and addressed?

2. **Cost Review**
   - [ ] Today's cost understood and within budget?
   - [ ] Any unusual spend patterns identified?

3. **Blockage Check**
   - [ ] Blocked tickets documented with next steps?
   - [ ] Owners notified of dependencies?

4. **Backup Consideration**
   - [ ] Any major work completed today that warrants a backup?
   - [ ] Settings → Data → Create backup if yes

---

## Common Operational Patterns

### Pattern 1: Healthy Execution Flow

```
Morning: Open work: 23, Blocked: 0, Live runs: 0
Assign work → Tickets created → Employees pick up → Live runs: 3-5
Mid-day: Open work: 15, Active counts growing, Cost: $2-3
Afternoon: Done counts growing, live runs tapering
Evening: Open work: 8, Blocked: 1, Cost: $4.50 total
```

### Pattern 2: Queue Saturation

```
Symptom: Open work: 67, Live runs: 0, Working: 0
Diagnosis:
  1. Check provider enabled (Settings → Providers)
  2. Test it (**Configure**, then **Test connection**)
  3. Check employee status lamps (any red Error lamps?)
  4. Check for blocked tickets preventing flow
Resolution:
  - Fix provider config OR reassign blocked work OR hire more employees
```

### Pattern 3: Provider Degradation

```
Symptom: Multiple runs failing with provider_error, live runs stuck
Diagnosis:
  1. Open Agent Runs panel → click failed run → see error
  2. Settings → Providers → **Configure** → **Test connection**
  3. Check status dashboard for provider (Anthropic/OpenAI/Ollama)
Resolution:
  - Wait for provider recovery OR switch to backup provider
  - Consider increasing Seconds per run (Settings → Agents → Run limits) for slower providers
```

### Pattern 4: Spend Spike Detection

```
Symptom: Today: $18.47 (normally $3-5/day)
Diagnosis:
  1. Agent runs panel → look for the highest cost
  2. Open expensive runs → review token count
  3. Check if agentic loops are hitting step budget repeatedly
Resolution:
  - Lower Steps per run or Tokens per run in Settings → Agents → Run limits
  - Review prompt complexity causing large token usage
  - Consider cheaper model for certain workloads
```

### Pattern 5: Blockage Cascade

```
Symptom: Blocked count rising (3 → 7 → 15), queues stalling
Diagnosis:
  1. Click the Blocked metric → look at the Blocked column on the board
  2. Review common block reasons (same dependency? same employee?)
  3. Employee queues → look for high Blocked counts
Resolution:
  - Address root dependency (unblock upstream tickets)
  - Reassign work from blocked employee
  - Create tickets for dependency resolution
```

---

## Advanced Tips

### 1. Use Keyboard Navigation

- `Cmd/Ctrl+K`: Open the command palette, then run `/show dashboard`, `/show tickets`, or `/show chat` to switch views
- `Cmd/Ctrl+Shift+K`: Open Copilot
- `Tab`: Move between controls
- `Enter`: Press the focused control
- `Esc`: Close drawers and dialogs

### 2. Use Color to Your Advantage

Scan for **anomalies**, not details:

- **Red**: something failed and needs attention now
- **Amber**: waiting for a person (blocked, needs approval, close to a limit)
- **Blue**: live right now
- **Green**: finished or healthy
- **Unlit**: idle or nothing to report
- **Blinking**: a warning nobody has acknowledged yet

### 3. Set Monitoring Intervals

Based on your org size and activity:

| Org Size | Check Frequency | Focus Areas |
|----------|-----------------|-------------|
| Small (1-5 employees) | 2-3x/day | Cost, blockages, failed runs |
| Medium (5-20 employees) | Hourly | Queue pressure, active runs, insights |
| Large (20+ employees) | Continuous | Keep the Dashboard open, watch live metrics |

### 4. Combine Views for Diagnosis

When troubleshooting, use multiple subviews together:

1. **Mission Control (default)**: See symptom (e.g., high blocked count)
2. **Timeline**: Walk backward to find trigger event
3. **Commands**: Identify what command preceded the issue
4. **Tickets**: Open affected ticket(s) for details
5. **Autonomy → Doctor**: Run health check for deeper diagnosis

---

## Related Sections

- [Command Palette](#6-command-palette): Creating work via natural language
- [Tickets & Work](#7-tickets--work-management): Managing durable work items
- [Copilot: Proactive Intelligence](#12-copilot-proactive-intelligence): Understanding insights
- [Autonomy Control Plane](#13-autonomy-control-plane): Governance and runtime health
- [Troubleshooting](#18-troubleshooting): Symptom-based debugging

---

*Enhanced Mission Control documentation: 350+ lines vs. original ~85 lines*

---

## 6. Command Palette

**Purpose:** The Command Palette is your keyboard-first control surface for Team-X. Type what you want in plain English, and the palette classifies your intent, fills in entities, confirms destructive actions, and executes, all without touching the mouse.

### When to Use the Command Palette

| Task | Use Palette | Manual Alternative | Time Saved |
|------|------------|-------------------|------------|
| **Hire an employee** | `Ctrl+K → "Hire a senior backend engineer"` | Open Hire dialog, browse catalog, select role | 10 seconds → 2 seconds |
| **Assign a ticket** | `Ctrl+K → "Assign the auth bug to Sarah"` | Open ticket, choose the assignee | 15 seconds → 3 seconds |
| **Check status** | `Ctrl+K → "What is everyone working on?"` | Visit Mission Control, read queues | 30 seconds → 5 seconds |
| **Navigate** | `Ctrl+K → "Take me to telemetry"` | Click Telemetry in the left rail | 5 seconds → 2 seconds |
| **Create work** | `Ctrl+K → "File a ticket for login crash"` | Open Tickets, click Create Ticket, fill form | 20 seconds → 5 seconds |

**The rule of thumb:** If you can describe it in one sentence, use the palette. Only click through menus for complex multi-field operations.

---

## How It Works

### The Four-Step Flow

```
┌─────────────────────────────────────────────────────────────────────┐
│ 1. PRESS INVOCATION                                                  │
│    Ctrl+K (Windows/Linux) or Cmd+K (macOS)                          │
├─────────────────────────────────────────────────────────────────────┤
│ 2. TYPE YOUR REQUEST                                                 │
│    Plain English: "File a ticket for the login crash"               │
│    Nothing is sent while you type. Enter sends it to your model     │
├─────────────────────────────────────────────────────────────────────┤
│ 3. CLASSIFICATION & ENTITY RESOLUTION                                │
│    Intent: create_ticket                                            │
│    Entities: { title: "login crash", priority: null, assignee: null }│
├─────────────────────────────────────────────────────────────────────┤
│ 4. CONFIRMATION & EXECUTION                                         │
│    Show the reading → Enter again (or Confirm) → Execute → Result   │
└─────────────────────────────────────────────────────────────────────┘
```

### Under the Hood

**Intent Classification:**
- When you press `Enter`, your input is analyzed by a natural language classifier
- 15 structured intents + `complex_request` fallback
- Confidence score determines routing
- Low confidence (< 0.5) routes to `complex_request` instead of failing

**Entity Resolution:**
- Employee names: Fuzzy match against roster (handles typos, partial names)
- Ticket references: "the auth bug" → search match on the title
- Projects, goals, meetings: Name-based resolution
- Missing entities: Palette prompts for required values

**Confirmation Gates:**
- **Write-side gate:** Agentic runs that create or assign work (decompose, delegate, review)
- **Destructive gate:** Fire, close ticket, end meeting, promote. The **Confirm** button is red
- **No gate:** Read-only operations, non-destructive writes. The second `Enter` runs them

---

## Supported Intents

### Employee Management Intents

#### `hire_employee`

**Purpose:** Create a new employee from the role catalog

**Examples:**
- "Hire a senior backend engineer"
- "We need a CTO"
- "Hire Sarah Chen as VP Product"
- "Add a frontend developer to the team"

**Entities extracted:**
- Role (required): "senior backend engineer" → matched to catalog
- Manager (optional): "reporting to Mike" → sets `reports_to` field
- Name (optional): "named Sarah" → overrides default role name

**Flow:**
1. Intent classified as `hire_employee`
2. Role catalog searched for match
3. If multiple matches, prompt to select
4. If single match, the palette shows the intent, the details it found, and a **Ready** lamp
5. `Enter` → employee created, appears in org chart

#### `fire_employee`

**Purpose:** Remove an employee from active work (soft-delete with audit trail)

**Examples:**
- "Fire James"
- "Let go of Sarah Chen"
- "Terminate Mike's employment"

**Confirmation:** destructive action, cannot be undone

**Flow:**
1. Intent classified as `fire_employee`
2. Employee name resolved (ambiguous = prompt to pick)
3. The palette shows "Confirm destructive action", a one-line summary, and a red **Confirm** button
4. Confirm → employee soft-deleted, audit event logged
5. Open tickets can be reassigned, projects transferred

#### `promote_employee`

**Purpose:** Change an employee's role to a different role from the catalog

**Examples:**
- "Promote Mike to VP Engineering"
- "Move Sarah to tech lead"
- "Promote Priya from IC to supervisor"

**Confirmation:** destructive action (role change is significant)

**Flow:**
1. Intent classified as `promote_employee`
2. Employee name resolved
3. New role extracted or prompted
4. The palette asks you to confirm
5. Confirm → role spec updated, level changed, tools allowed updated

---

### Ticket Management Intents

#### `create_ticket`

**Purpose:** Create a new ticket with auto-generated title and fields

**Examples:**
- "File a ticket for the login crash"
- "New ticket: optimize dashboard query"
- "Create a high priority ticket: API is down"
- "Ticket for Sarah: redesign the onboarding flow"

**Entities extracted:**
- Title (required): "login crash" → becomes ticket title
- Priority (optional): "high priority" → sets priority field. "P0", "urgent" and "blocker" count as Critical, "P1" as High, "P2" as Medium, "P3" as Low, and any other word as Medium
- Assignee (optional): "for Sarah" → sets assignee
- Description (optional): details beyond the title → sets description

**Flow:**
1. Intent classified as `create_ticket`
2. Entities extracted from input
3. The palette shows the fields it found
4. `Enter` to run it, or reword the command first
5. Ticket created in Open status. The notice that follows has an **Undo** button

#### `assign_ticket`

**Purpose:** Reassign an existing ticket to a different employee

**Examples:**
- "Assign the auth bug to Sarah"
- "Give the login bug to James"
- "Reassign the login crash to Mike"
- "Ticket for frontend redesign goes to Priya"

**Entities extracted:**
- Ticket (required): "the auth bug" → matched against ticket titles
- Assignee (required): "Sarah" → resolved to employee ID

**Flow:**
1. Intent classified as `assign_ticket`
2. Ticket and assignee resolved
3. The palette shows the ticket and the assignee
4. `Enter` → ticket reassigned, previous assignee notified

#### `close_ticket`

**Purpose:** Mark a ticket as Done

**Examples:**
- "Close the login bug"
- "Mark the auth bug as done"
- "Complete the login fix"

**Confirmation:** destructive action (changes workflow state)

**Flow:**
1. Intent classified as `close_ticket`
2. Ticket resolved
3. The palette asks you to confirm
4. Confirm → status changes to Done, and the card moves to the Done column

#### `reopen_ticket`

**Purpose:** Return a Done ticket to Open status

**Examples:**
- "Reopen the login bug"
- "The login bug is back - reopen it"
- "The auth bug needs more work"

**Flow:**
1. Intent classified as `reopen_ticket`
2. Ticket resolved
3. `Enter` → status changes to Open, and the audit trail records it

---

### Project & Goal Intents

#### `create_project`

**Purpose:** Create a new project to organize related work

**Examples:**
- "Start a project called Onboarding Redesign"
- "New project for Q2 launch"
- "Create project: Website Redesign, to replace the old site"

**Entities extracted:**
- Name (required): "Onboarding Redesign"
- Description (optional): "to replace the old site" → sets description
- A lead, a goal and a target date are not kept. When you name a lead or a goal, the palette says that it is not set here. To set them, create the project in **Projects**

**Flow:**
1. Intent classified as `create_project`
2. Entities extracted
3. The palette shows what it found
4. `Enter` → project created, appears on the Projects board

#### `create_goal`

**Purpose:** Create a goal for the company

**Examples:**
- "Add a goal: ship MVP by end of quarter"
- "Set a goal for 99.9% uptime"
- "Goal: complete 50 tickets this month"

**Entities extracted:**
- Title (required): "ship MVP by end of quarter"
- Description (optional): details beyond the title → sets description
- A target date is not kept, and the palette says so when you name one. To set one, create the goal in **Projects**

**Flow:**
1. Intent classified as `create_goal`
2. Entities extracted
3. The palette shows what it found
4. `Enter` → goal created

---

### Meeting Intents

#### `call_meeting`

**Purpose:** Start a live meeting

**Examples:**
- "Call a meeting about the launch"
- "All-hands about the Q3 roadmap"
- "Meeting: design review for the dashboard"

**Entities extracted:**
- Agenda (required): "design review" → sets meeting agenda
- Participants are not read. The meeting starts with the first active employee alone, who also chairs it. The palette names them before you run it, and says that all other work waits until you end the meeting. To choose who attends, call it from **Meetings**

**Flow:**
1. Intent classified as `call_meeting`
2. Agenda extracted (missing = prompt to add it)
3. Meeting started with that employee
4. The **Meetings** lamp at the bottom of the window turns blue

#### `end_meeting`

**Purpose:** Conclude an active meeting and archive the transcript

**Examples:**
- "End the meeting"
- "Wrap up the all-hands"
- "Close the design review meeting"

**Confirmation:** destructive action (ends collaboration session)

**Flow:**
1. Intent classified as `end_meeting`
2. Active meeting identified
3. The palette asks you to confirm
4. Confirm → meeting archived, minutes saved, attendees return to idle

---

### Status & Navigation Intents

#### `check_status`

**Purpose:** Get a quick overview of team activity, queue pressure, or blockages

**Examples:**
- "What is everyone working on?"
- "Show me the team's status"
- "Who's blocked right now?"
- "Queue status for engineering team"

**Flow:**
1. Intent classified as `check_status`
2. If filter specified ("engineering team"), apply it
3. Show status summary:
   - Active employees
   - Queue pressure
   - Blocked work count
   - Recent completions

#### `show_view`

**Purpose:** Navigate directly to any view in Team-X

**Examples:**
- "Take me to projects"
- "Open the audit log"
- "Go to settings"
- "Show autonomy control plane"

**Flow:**
1. Intent classified as `show_view`
2. View name resolved to navigation target
3. Switch to requested view immediately

---

### Vault Intent

#### `search_vault`

**Purpose:** Search the company file vault for documents and deliverables

**Examples:**
- "Find the API spec"
- "Search vault for onboarding docs"
- "Show me the design mockups"

**Flow:**
1. Intent classified as `search_vault`
2. Query extracted
3. Search performed against vault (FTS5 if available)
4. Results shown, click to open file

---

### Complex Request Intent

#### `complex_request` (The Fallback)

**Purpose:** Multi-hop questions, analysis, free-form requests that don't fit structured intents

**Examples:**
- "Why is the frontend team behind?"
- "Summarize what the CEO did this week"
- "Who should I assign the auth bug to?"
- "Compare cost across providers since Monday"
- "Which role should I hire next given current tickets?"
- "Plan the next sprint based on open tickets"

**Flow:**
1. Intent classified as `complex_request` (or low confidence fallback)
2. Routes to **agentic loop** with read-only tools
3. Shows step-log mode as loop progresses:
   - Plan cards (agent reasoning)
   - Tool calls (query_employees, query_tickets, etc.)
   - Tool results (data from database)
   - Answer card (final grounded response)
4. The footer shows steps, tokens and cost so far
5. Click **Open thread** to view the full transcript in the chat drawer

**What makes it different:**
- Uses read-only query tools (no writes, no ticket creation)
- Grounded answers from live company data
- Hard budgets (max steps, max tokens, timeout)
- Persisted thread for later review

**See also:** [Agentic Loop documentation](agentic-loop.md) for full technical details.

---

## Confirmation Gates

### Destructive Actions

**Triggered by:** `fire_employee`, `close_ticket`, `end_meeting`, `promote_employee`

**Visual:**
```
┌─────────────────────────────────────────────────────────────────┐
│ Fire employee                                        Needs you   │
│ Employee        Mike Reyes                                       │
│                                                                  │
│ Confirm destructive action                                       │
│ Fire Mike Reyes (Senior Fullstack Engineer)?                     │
│                                                                  │
│ Enter moves to Confirm. Enter again runs it. [Cancel] [Confirm]  │
└─────────────────────────────────────────────────────────────────┘
```

**Why it exists:** Prevents accidental employee termination, premature ticket closure, or meeting interruption.

**Best practice:** Read the summary carefully. The palette does not list the open work behind it, so check for:
- Active work that will be orphaned
- Project leadership that needs reassignment
- Meeting participants who will be disconnected

### Write-Side Agentic Runs

**Triggered by:** `complex_request` with one of the phrases below, or any task that the Copilot suggested

**Visual:**
```
┌─────────────────────────────────────────────────────────────────┐
│ Confirm write-side agentic run                       Needs you   │
│                                                                  │
│ This request may ask for new tickets and work for the team,      │
│ which you approve in Autonomy, or reopen a finished ticket.      │
│ The task: "decompose the frontend redesign into tickets"         │
│                                                                  │
│ Enter moves to Confirm. Enter again runs it. [Cancel] [Confirm]  │
└─────────────────────────────────────────────────────────────────┘
```

**Why it exists:** Such a run can fill your approval inbox and reopen a finished ticket.

**Phrases that ask first:**
- decompose / delegate / break down / split into / create ticket / file ticket / assign ticket / plan task / review deliverable
- The words must stand next to each other: "create a ticket" does not ask. A subtask the run delegates waits in **Autonomy > Approvals** in every case

**See also:** [Task Planner documentation](task-planner.md) for write-side tool details.

---

## Ambiguous Matches

### When Entities Are Unclear

**Example:** You type "Assign ticket to Sarah" but there are two Sarahs:

```
┌─────────────────────────────────────────────────────────────────┐
│ Multiple matches found:                                          │
│                                                                  │
│ 1. Sarah Chen (VP Product)                                       │
│ 2. Sarah Park (UX Researcher)                                    │
│                                                                  │
│ Use the arrow keys, then Enter to pick                           │
└─────────────────────────────────────────────────────────────────┘
```

**Resolution:**
1. The palette shows a **Needs detail** lamp and lists the candidates
2. Use the arrow keys to navigate, or click one
3. Press Enter to put the choice into the command. The palette reads it again at once, and the next Enter runs it
4. Or type more specific name ("Sarah Chen") to narrow

### Fuzzy Matching

The palette forgives typos and partial names:

| Your Input | Matches |
|------------|---------|
| "Sar" | Sarah Chen, Sarah Park |
| "Mik" | Mike Reyes, Mike Kim |
| "backend eng" | Senior Backend Engineer, Backend Engineer |
| "auth bug" | Fix auth crash, Auth API redesign |

**If the match is too broad:** Palette prompts for clarification. If the match is unique, proceeds automatically.

---

## Command History

### Accessing History

**In the palette:**
1. Press `Ctrl+K` / `Cmd+K` to open
2. Leave input empty (don't type anything)
3. Press `ArrowUp` to cycle backward through history
4. Press `ArrowDown` to cycle forward

**What you see:**
```
┌─────────────────────────────────────────────────────────────────┐
│ Recent                                                           │
│ Why is the frontend team behind?                                 │
│ Assign "Fix auth crash" to Sarah Chen                            │
│ Create a ticket for the login crash                              │
│ Hire a senior backend engineer                                   │
│ Show me the team's status                                        │
│                                                                  │
│ Enter reads it, Enter again runs it. Up and Down recall earlier  │
│ commands. /show opens a view.                                    │
└─────────────────────────────────────────────────────────────────┘
```

### Re-running Commands

1. Select a previous command from history
2. Press `Enter` to have it read, and `Enter` again to run it
3. Entities re-resolved (employee still exists? ticket still open?)

**Use cases:**
- Re-assign similar work to the same employee
- Re-run status checks throughout the day
- Repeat navigation commands

**Persistence:** History survives app restart. Last 20 commands retained.

---

## Slash Commands

### Purpose: Deterministic Navigation

Slash commands bypass NLU classification for direct, predictable navigation.

### Available Slash Commands

```
/show dashboard     → Open the Dashboard
/show autonomy      → Open Autonomy
/show org           → Open the org chart
/show projects      → Open Projects
/show tickets       → Open Tickets
/show meetings      → Open Meetings
/show chat          → Open Chat
/show files         → Open Files
/show telemetry     → Open Telemetry
/show audit         → Open Audit
/show models        → Open Models
/show settings      → Open Settings
/show user-guide    → Open the User Guide
```

### When to Use Slash Commands

| Use slash commands when... | Use natural language when... |
|----------------------------|------------------------------|
| You know exactly where you want to go | You're not sure of the exact view name |
| You want guaranteed navigation | You want to explore or discover |
| You're building muscle memory | You're describing intent, not destination |
| Speed matters (0.5s vs 2s) | Accuracy matters more than speed |

**Example:**
- `/show telemetry`: jumps directly to Telemetry (0.5s)
- "Take me to cost analytics": classifies as `show_view` → Telemetry (2s)

Both work. Slash is faster when you know it.

---

## Complex Request Patterns

### Analysis Patterns

**Questions the agentic loop can answer:**

| Pattern | Example | What It Does |
|---------|---------|--------------|
| **Why questions** | "Why is the frontend team behind?" | Queries tickets, events, identifies blockers |
| **Comparison** | "Compare Sarah and Mike's output" | Queries employee telemetry, ranks by output |
| **Summary** | "Summarize the Q2 launch project" | Queries project, linked tickets, synthesizes |
| **Who should** | "Who should I assign this to?" | Queries employee load, role fit, availability |
| **What happened** | "What did the CEO do this week?" | Queries events, runs, meetings for employee |
| **How many** | "How many critical tickets do we have?" | Counts tickets by priority filter |
| **Find blockers** | "Find all blocked tickets for Mike" | Filters tickets by assignee + status |
| **Cost analysis** | "Which provider cost the most this week?" | Queries telemetry, aggregates by provider |

### Multi-Hop Examples

**Pattern:** Question → Tool Call → Observation → Follow-up Tool → Answer

**Example 1: Root Cause Analysis**
```
You: "Why is the login crash ticket still blocked?"

Loop Step 1 (plan):
"I'll check the blocked ticket details and look for related events."

Loop Step 2 (tool_call):
query_tickets({ status: "blocked", title_contains: "login crash" })

Loop Step 3 (tool_result):
{ rows: [{ id: 47, title: "Login crash", status: "blocked", block_reason: "Waiting for backend API fix" }] }

Loop Step 4 (tool_call):
query_tickets({ assignee: "Mike Chen", status: "in_progress", title_contains: "backend API" })

Loop Step 5 (tool_result):
{ rows: [{ id: 52, title: "Backend API authentication fix", status: "in_progress", assignee: "Mike Chen" }] }

Loop Step 6 (answer):
"The Login crash ticket is blocked because it's waiting on Backend API authentication fix, which is currently in progress and assigned to Mike Chen. Once Mike completes the API fix, Login crash should unblock. [2 tickets, 1 blocker identified]"
```

**Example 2: Workload Balancing**
```
You: "Who has the most open tickets and should I reassign any?"

Loop Step 1 (plan):
"I'll query ticket counts by assignee, identify who is overloaded, and suggest reassignments based on role fit."

Loop Step 2 (tool_call):
query_tickets({ group_by: "assignee", status: ["open", "in_progress"] })

Loop Step 3 (tool_result):
{ rows: [
  { assignee: "Sarah Chen", count: 12 },
  { assignee: "Mike Reyes", count: 3 },
  { assignee: "Priya Singh", count: 7 }
]}

Loop Step 4 (tool_call):
query_employees({ role_contains: "frontend" })

Loop Step 5 (tool_result):
{ rows: [
  { name: "Sarah Chen", role: "Frontend Lead", capacity: 10 },
  { name: "Priya Singh", role: "Frontend Developer", capacity: 10 }
]}

Loop Step 6 (answer):
"Sarah Chen has 12 open tickets (exceeding her capacity of 10). Consider reassigning 2-3 frontend tickets to Priya Singh, who has only 7 open tickets and room in her queue. Both are frontend-focused, so role fit is strong. [3 employees, 22 total open tickets assessed]"
```

---

## Command Palette Best Practices

### 1. Be Specific with Names

**Vague:** "Assign ticket to Sarah" (ambiguous if 2+ Sarahs)
**Specific:** "Assign ticket to Sarah Chen" (unambiguous)

### 2. Include Key Details in One Pass

**Multiple commands:**
```
"File a ticket"
[Create ticket form opens...]
"Title: Login crash"
[Type title...]
"Priority: Critical"
[Select priority...]
"Assign to Mike"
[Search assignee...]
```

**Single command:**
```
"File a critical ticket for Mike: login crash on Safari"
[All entities extracted, one confirmation]
```

### 3. Use Complex Requests for Analysis

**Wrong tool:** Creating a ticket to ask "Who's overloaded?"
**Right tool:** `Ctrl+K → "Who has the most open tickets and needs help?"`

Complex request queries live data and gives immediate answer. No ticket needed.

### 4. Check Confirmation Gates Carefully

**Before confirming a destructive action:**
- [ ] Correct employee identified?
- [ ] Active work will be reassigned?
- [ ] Project leadership needs transfer?
- [ ] Meeting attendees will be disconnected?

**Before confirming a write-side run:**
- [ ] Right number of tickets to create?
- [ ] Correct assignee for delegation?
- [ ] Decomposition makes sense?

### 5. Use History for Repetitive Work

**Pattern:** You're assigning similar tickets all day

Instead of typing "Assign #X to Sarah" each time:
1. Run it once
2. Next time, press `Ctrl+K` → `ArrowUp`
3. Edit ticket number, keep Sarah
4. Press Enter to have it read, and Enter again to run it

### 6. Natural Language is Forgiving

All of these work the same:
- "Create a ticket"
- "File a ticket"
- "New ticket"
- "Ticket for"
- "Make a ticket"

**Don't overthink phrasing.** The classifier handles variation.

---

## Troubleshooting Command Palette

### "My command wasn't recognized"

**Diagnosis:**
- Intent classification failed (< 0.5 confidence)
- Routed to `complex_request` instead

**Fix:**
1. Rephrase with structured verb: "Hire..." / "Create..." / "Assign..."
2. Or accept `complex_request` route if it makes sense (analysis vs. action)

### "It picked the wrong employee"

**Diagnosis:**
- Ambiguous name match

**Fix:**
1. Type more specific name (full name, unique identifier)
2. Or select from disambiguation list when prompted

### "Confirmation card showed wrong action"

**Diagnosis:**
- Entity extraction error (wrong ticket, wrong priority)

**Fix:**
1. Don't confirm; press `Esc` to cancel
2. Rephrase with more detail: "Close the login crash ticket" not "Close the ticket"

### "History is gone / Empty"

**Diagnosis:**
- First-time install or data reset

**Fix:**
- History builds as you use the palette
- Last 20 commands retained indefinitely

---

## Related Sections

- [Agentic Loop](agentic-loop.md): Complex request technical details
- [Task Planner](task-planner.md): Write-side agentic decomposition
- [Tickets & Work](#7-tickets--work-management): Managing created tickets
- [Mission Control Dashboard](#5-mission-control-dashboard): Viewing command history

---

*Enhanced Command Palette documentation: 320+ lines vs. original ~80 lines*

## 7. Tickets & Work Management

**Purpose:** Tickets are the unit of accountable work in Team-X. They capture requirements, assign ownership, track progress, host collaboration, and preserve audit evidence. Use tickets for any work that needs to be remembered, assigned, reviewed, or verified.

### When to Use Tickets (vs. Chat)

| Use Tickets When... | Use Chat When... |
|---------------------|------------------|
| Work needs a deadline or owner | Quick question or clarification |
| Multiple employees should collaborate | One-to-one conversation |
| You need an audit trail | Informal discussion |
| Work produces deliverables | Status check or temperature read |
| Progress should be visible in queue | Temporary coordination |
| Work links to a project or goal | Social check-in |

**Rule of thumb:** If the result should be remembered, assigned, reviewed, or verified → make it a ticket.

---

## Ticket Structure

### Core Fields

| Field | Type | Required? | Purpose |
|-------|------|-----------|---------|
| **Title** | Text | Yes | Quick identification in lists and queues |
| **Description** | Rich text | Recommended | Full requirements, context, constraints |
| **Priority** | Enum | Yes (defaults to Medium) | Urgency and sequencing guidance |
| **Status** | Enum | Yes (defaults to Open) | Workflow state |
| **Assignee** | Employee | No (unassigned OK) | Primary owner and executor |
| **Participants** | Employee list | No | Collaboration team |
| **Project** | Project | No | Initiative grouping |
| **Due Date** | Date | No | Time pressure and calendar visibility |
| **Attachments** | Vault files | No | Source material and deliverables |

### Status Workflow

```
┌─────────┐     ┌──────────────┐     ┌──────────┐     ┌──────────┐
│  Open   │────▶│ In Progress  │────▶│ Blocked  │────▶│   Done   │
└─────────┘     └──────────────┘     └──────────┘     └──────────┘
     ▲                                   │                 │
     │      drag back when unblocked     │                 │
     └───────────────────────────────────┘                 │
     ▲                                                     │
     └─────────────────────────────────────────────────────┘
          drag out of Done (or palette "reopen ticket…")
```

| Status | Meaning | When to Use |
|--------|---------|-------------|
| **Open** | Ticket created, not yet started | New work, backlog queue, assignment pending |
| **In Progress** | Someone is actively working | Assignee has engaged, work underway |
| **Blocked** | Waiting on dependency or decision | External blockage, needs input, cannot proceed |
| **Done** | Work completed | Verified deliverable, resolved issue, finished task |

**Reopening:** Drag a Done card back into an active lane, or use the palette's reopen intent ("reopen the login bug"). The audit trail preserves the original completion; reopening creates a new work cycle.

### Priority Levels

| Priority | When to Use | Example |
|----------|-------------|---------|
| **Critical** | Blocking launch, security issue, data loss | "Production authentication failing" |
| **High** | User-facing bug, deadline-driven feature | "Checkout page broken before sale" |
| **Medium** | Normal work, standard features | "Implement user profile page" |
| **Low** | Nice-to-have, backlog, research | "Investigate new charting library" |

**Tip:** Use Critical sparingly. If everything is Critical, nothing is.

---

## Creating Tickets

### Method 1: Command Palette (Fastest)

**Advantages:** Natural language, automatic intent classification, quick capture

```
Press Ctrl+K / Cmd+K → "File a ticket to implement user authentication"
```

The classifier extracts:
- Intent: `create_ticket`
- Title: Auto-generated from your description
- Details: Priority, assignee and description, when you name them. It does not ask for them and takes no due date. Priority and assignee can be changed in the open ticket

**Examples:**
- "Create a critical ticket: database migration is blocking deployment"
- "File a ticket for Sarah: redesign the onboarding flow"
- "New ticket high priority: fix the login crash"

### Method 2: Tickets Tab (Full Control)

**Advantages:** Every field in one form

**Steps:**
1. Click **Tickets** in the left rail
2. Click **Create Ticket** (top right)
3. Fill in fields:
   - **Title**: Short, specific description
   - **Description**: Full requirements
   - **Assignee**: Choose owner (optional; an assigned employee starts work as soon as the ticket is filed)
   - **Priority**: Low, Medium, High or Critical
   - **Due date**: Set deadline (optional)
4. Click **Create Ticket**
5. To add people or files, open the ticket. To link it to a project, open the project and add the ticket there

### Method 3: Task Planner (Decomposition)

**Advantages:** AI-powered breakdown, automatic delegation, workload-scored assignment

**Use when:** You have a complex project and want Team-X to decompose it into subtasks with optimal assignees.

```
Press Ctrl+K / Cmd+K → "Decompose the Q2 launch project into tickets"
```

The Task Planner:
1. Analyzes the project scope
2. Generates 5-10 subtask tickets (configurable via `planner_max_tickets`)
3. Assigns each subtask using workload scoring (role-fit + availability)
4. Asks you to confirm before creating tickets
5. Writes all tickets to the queue with proper assignees

See [Task Planner documentation](task-planner.md) for full details.

---

## The Kanban Board

### Board Layout

```
┌─────────────┬───────────────────┬─────────────┬─────────────┐
│    Open     │   In Progress     │   Blocked   │    Done     │
│   (8)       │      (3)          │     (2)     │    (12)     │
├─────────────┼───────────────────┼─────────────┼─────────────┤
│ ┌─────────┐ │ ┌───────────────┐ │ ┌─────────┐ │ ┌─────────┐ │
│ │Auth impl│ │ │Dashboard fix │ │ │API wait │ │ │Login   │ │
│ │ Sarah   │ │ │ Mike         │ │ │ Mike    │ │ │ Sarah   │ │
│ │ High    │ │ │ Medium       │ │ │ High    │ │ │ Done    │ │
│ └─────────┘ │ └───────────────┘ │ └─────────┘ │ └─────────┘ │
│ ┌─────────┐ │ ┌───────────────┐ │ ┌─────────┐ │ ┌─────────┐ │
│ │Docs     │ │ │Chart lib     │ │ │Design   │ │ │Search  │ │
│ │Unassigned│ │ │ Priya        │ │ │ Priya   │ │ │ Priya   │ │
│ │ Low     │ │ │ Low          │ │ │ Medium  │ │ │ Done    │ │
│ └─────────┘ │ └───────────────┘ │ └─────────┘ │ └─────────┘ │
└─────────────┴───────────────────┴─────────────┴─────────────┘
```

### Reading the Board

**Column counts** tell you queue health:
- **Open** (unlit lamp): Backlog → High count = need capacity or prioritization
- **In progress** (blue lamp): Active work → Low count = good flow, High count = WIP scattering
- **Blocked** (amber lamp): Stalled work → Any count > 0 needs attention
- **Done** (green lamp): Completed work → Review before archival to verify quality

In a window narrower than 1280 pixels, the board shows two columns by two.

**Card information at a glance:**
- **Title**: What the work is
- **Assignee**: Who owns it (blank = unassigned)
- **Priority lamp**: Urgency level (High and Critical light a lamp; Low and Medium show none)
- **Due date**: Shown when set; reads "Overdue" in red once it has passed
- **Labels**: Shown when the ticket has any

**Drag-and-drop:** Move cards between columns to update status. The audit log records every status change.

---

## Ticket Detail Panel

Click any ticket card to open it in a drawer over the board. The drawer reads
top to bottom.

### Identity & Status

The header shows the ticket title, a status lamp with its word, and the
priority, due date and labels. **Close** closes the drawer. Below it you can
change **Status**, **Priority** and **Assignee**. Status also changes when you drag the card
between board lanes or use the command palette. An assigned ticket can change
hands but cannot go back to unassigned.

### Description & Ticket Memory

The description sits under the header. When the thread has a digest or a
checkpoint, one line below the discussion says what is remembered, and
**Inspect** opens it in Autonomy → Memory.

### Participants

**People** lists every employee on the ticket thread; the owner is marked
"assignee". Add participants from the picker; click **Remove** beside a name to
take someone off.
They stay off it until you add them again or give them the ticket. Participants are
who Team-X wakes when a human comments.

### Attachments

Vault files linked to this ticket: source material in, agent-created
deliverables out. Pick a file from **Attach a file from the vault** to link it.

The next time an employee works on the ticket, their provider or runtime gets the
names and the text of the last four text files, about 1,200 tokens in all. PDF,
Word, Excel and images cannot be read. Of [a file that can hold passwords](./using-the-vault.md#files-that-can-hold-passwords),
such as `.env`, `credentials.json` or `secrets.yaml`, only the name is sent. See
[What Employees Get of Them](./using-the-vault.md#what-employees-get-of-them).

### Discussion Thread

The full conversation history. Your messages are labeled "You"; employee
replies carry the employee's name. `Ctrl/Cmd+Enter` or **Comment** sends;
`Enter` starts a new line.

### Closing

Set **Status** to Done to close the ticket. To reopen it, set **Status** back,
drag the card out of the Done lane, or use the palette's reopen intent
("reopen the login bug"). Every status change, participant change, comment, and
attachment lands in the append-only audit log.

---

## Participant Wake Semantics

**This is critical:** Ticket threads wake participants differently than 1:1 chat.

### Who Wakes When You Comment?

When a human adds a comment to a ticket thread:

1. **All current participants** are woken (notified and ready to respond)
2. **Everyone who has written on the ticket** is woken too, unless you removed them
3. **The assignee** (if different from above) is woken

Employees who have left the company are not.

**Example scenario:**

```
Ticket: "Fix login bug"
- Created by: You (human)
- Participants: Mike (SWE), Sarah (QA)
- Thread history:
  - You: "Login is crashing on Safari"
  - Mike: "I'll investigate"
  - Sarah: "I'll test once fixed"

Current state: Ticket is In Progress, assigned to Mike

You add comment: "Any update on the Safari crash?"

Who wakes:
✅ Mike (current participant + assignee)
✅ Sarah (current participant, has written here)

Both receive the comment and can respond.
```

### Why This Matters

**Problem:** Without multi-author wake-ups, critical context gets lost.

**Example:** Mike fixed the bug, but Sarah (QA) doesn't know it's ready for testing. If only the most recent speaker was woken, Sarah would never see the completion.

**Solution:** Your comment wakes all participants and everyone who has written on the ticket. The full collaboration team stays in the loop.

### Difference from 1:1 Chat

| 1:1 Chat | Ticket Thread |
|----------|---------------|
| Only two participants: you and the employee | Multiple participants: assignee + added collaborators |
| Comment wakes only the employee | Comment wakes all participants and everyone who has written there, except people you removed |
| No status tracking | Status workflow (Open → In Progress → Blocked → Done) |
| No audit trail | Full audit of changes and comments |
| Temporary coordination | Durable work record |

**Use chat** for quick questions. **Use tickets** for accountable work.

---

## Ticket Memory

### What is Ticket Memory?

Long-running ticket threads accumulate context. Team-X uses **digests** and **checkpoints** to manage this:

- **Digest**: Condensed summary of prior conversation (periodic, configurable)
- **Checkpoint**: Resumable state snapshot (manual or automatic)

### Memory Card

Once a thread has a digest or a checkpoint, the ticket shows one line below the discussion: "Remembers:" and a short summary. Click **Inspect** to see the digest and checkpoints in Autonomy → Memory.

### When Memory Matters

**Scenario:** Long ticket thread (50+ messages, 2+ weeks of work)

**Problem:** If you comment "What did we decide about the error handling?", the employee needs to scroll through 50 messages to find the answer.

**Solution:**
1. Read the "Remembers:" line for the digest summary
2. If digest doesn't capture it, ask for checkpoint: "Summarize our error handling decision and checkpoint it"
3. Future questions reference the checkpoint instead of replaying raw history

### Memory Settings

Configure default memory behavior in **Settings → Memory**:

| Setting | Default | Effect |
|---------|---------|--------|
| **Pack Budget** | 8000 tokens | Max context sent to model per turn |
| **Recent Turn Window** | 5 turns | How many recent messages sent verbatim |
| **Checkpoint Depth** | 3 checkpoints | How many historical checkpoints preserved |
| **Digest Cadence** | Every 10 turns | How often conversation is summarized |

**Adjust these** for long-running tickets:
- Increase **Pack Budget** for complex work (costs more tokens)
- Increase **Recent Turn Window** for detailed context (costs more tokens)
- Increase **Checkpoint Depth** for long threads (uses more storage)

---

## Ticket Lifecycle Examples

### Example 1: Simple Bug Fix

```
1. CREATE
   - You: Press Ctrl+K → "File a critical ticket for Mike: login crashes on Safari"
   - System: Shows what it read, with critical priority and Mike. You press Enter to file it
   - Result: the ticket is created in Open, assigned to Mike (SWE)

2. ASSIGN & START
   - Mike sees ticket in his queue, status changes to In Progress
   - Mike: "I'll investigate the Safari crash. Reproducing now."
   - Tool call: Mike reads error logs
   - Mike: "Found it: race condition in auth state. Fixing now."

3. BLOCK & UNBLOCK
   - Mike: "Need design decision: should we show error modal or silent redirect?"
   - Ticket status changes to Blocked (awaiting design input)
   - You (comment): "Use error modal, preserve user input"
   - Ticket status changes back to In Progress

4. COMPLETE
   - Mike: "Fix deployed. Testing on Safari now."
   - Tool call: Mike runs tests, all pass
   - Mike: "Safari login working. Ready for QA."
   - You add Sarah (QA) as participant
   - Sarah: "Tested on Safari 17. Login works. Closing."
   - Status: Done

5. AUDIT
   - Audit log shows: created → assigned → in_progress → blocked → in_progress → done
   - Full thread preserved with tool calls and test results
```

### Example 2: Multi-Participant Feature

```
1. CREATE
   - You: Tickets tab → Create Ticket
   - Title: "User profile page with avatar upload"
   - Description: Full requirements with design mock
   - Priority: High
   - Assignee: Priya (Frontend)
   - Participants: Priya (Frontend), Mateo (Backend), Lin (Design)
   - Project: Q2 Feature Rollout
   - Due Date: March 20

2. COLLABORATION
   - Lin (Design): "Attached updated mock with avatar crop guidelines."
   - [Attachment: avatar-mock-v2.png]
   - Priya (Frontend): "I'll build the React component. Mateo, do we have an upload endpoint?"
   - Mateo (Backend): "Yes, POST /api/avatar. Requires auth token. Documenting."
   - [Mateo creates attachment: avatar-api-spec.md]
   - Priya: "Component built. Testing with mock endpoint."

3. COORDINATION
   - You (comment): "Any blockers on avatar upload?"
   - Ticket wakes: Priya, Mateo, Lin, You
   - Priya: "Waiting on Mateo's endpoint to go to staging."
   - Mateo: "Deploying to staging now. Ready in 5 min."
   - [All participants see Mateo's message]

4. COMPLETION
   - Priya: "Avatar upload working end-to-end. Attaching screenshot."
   - [Attachment: avatar-upload-success.png]
   - You: "Looks great. Closing."
   - Status: Done
```

---

## Working with Tickets

### Assigning Work

**Automatic assignment:**
- Create ticket with assignee → employee sees it in their queue
- No extra prompting needed → they "own" the work

**Reassigning:**
- Open the ticket → change **Assignee**
- Previous assignee notified, new assignee receives ticket
- Audit log records the reassignment

**Unassigned tickets:**
- Stay in Open column
- Visible to all employees (whoever has capacity can pick up)
- Use for "whoever is free" work distribution

### Updating Status

**Method 1: Drag and drop (primary)**
- Drag the ticket card between columns on the Kanban board (Open / In Progress / Blocked / Done)
- Status updates automatically, and the audit log records the change
- Or open the ticket and pick a new **Status**

**Method 2: Command Palette**
```
Press Ctrl+K → "Close the login bug"
Press Ctrl+K → "Mark the auth bug as blocked"
```

### Managing Participants

**Adding participants:**
- Open the ticket → **People**
- Pick an employee from **Add someone to the discussion**
- New participants see full thread history

**Removing participants:**
- Click **Remove** beside the participant's name
- They lose access to future thread updates
- They stay off the ticket until you add them again or give them the ticket. Work scheduled for them on it reaches them in their own chat
- Historical comments remain visible

**Why add participants?**
- Cross-functional work (design + frontend + backend)
- Expert consultation (add senior engineer for code review)
- Notification (add stakeholder so they see progress)

### Attaching Files

**From vault:**
1. Open the ticket → **Files**
2. Pick a file from **Attach a file from the vault**
3. File appears in ticket. Employees get its name, and its text if it is one of the last four text files, the next time they work on the ticket. Of a file that can hold passwords, such as `.env` or `credentials.json`, they get only the name

**Agent-created files:**
When an employee creates a deliverable (code, doc, design):
1. File saved to employee workspace
2. If vault enabled, copied to company vault
3. Tagged as `agent-created`
4. Attach it to the ticket yourself

**Use cases:**
- Requirements documents
- Design mockups
- API specifications
- Test results
- Deliverable artifacts

### Closing and Reopening

**Closing:**
1. Set **Status** to Done in the ticket, or drag the card to Done
2. Card moves to the Done lane
3. Assignee and participants notified
4. Audit log records closure
5. Replies that had not started are dropped, and stay dropped if the ticket is reopened

**Reopening:**
1. Set **Status** back, drag the Done card into an active lane, or use the palette ("reopen the login bug")
2. Assignee is retained (change it if needed)
3. Add a comment explaining why it reopened; participants wake on your comment
4. Audit log shows the original completion plus the reopening

When an agent reviews finished work and rejects it, the ticket reopens by itself: back to Open, with the same employee. The Timeline shows the verdict and the reopening. Add a comment to start the employee on it again.

---

## Ticket Best Practices

### 1. Write Strong Descriptions

**Weak:**
```
Implement auth
```

**Strong:**
```
Implement user authentication with the following requirements:
- JWT tokens with 24-hour expiry
- Refresh token rotation
- Password reset flow via email
- Rate limiting on login endpoint
- Audit logging for auth events

See attached API spec for endpoint details.
```

**Why it matters:** Employees act on what they understand. Vague descriptions produce vague results.

### 2. Use Priority Correctly

| Priority | Use For | Example |
|----------|---------|---------|
| **Critical** | Production down, security issue, data loss | "Payment processing failing" |
| **High** | User-facing bug, deadline-driven | "Checkout broken before sale" |
| **Medium** | Standard work, normal features | "Implement user profile" |
| **Low** | Nice-to-have, research, backlog | "Evaluate new libraries" |

**Rule:** If >20% of tickets are Critical, you're not using the scale correctly.

### 3. Link to Projects

**Without project links:**
- Tickets are isolated work items
- No connection to larger initiatives
- Hard to see progress on goals

**With project links:**
- Tickets roll up to project progress
- Project card shows completion percentage
- Easy to answer "How is Q2 Launch going?"

**How:** Open the project from the Projects board and pick the ticket from **Add a ticket**.

### 4. Add Participants Proactively

**When starting a ticket, ask:**
- Who needs to see this work?
- Who has expertise to contribute?
- Who needs to be notified when it's done?

**Add them upfront** instead of adding mid-thread. Full context from day 1.

### 5. Use Due Dates for Time Pressure

**Not every ticket needs a due date.** Use them when:
- External deadline exists (launch, client delivery)
- Coordination required (dependency on other ticket)
- Time-sensitive work (security patch, hotfix)

**Effect:** Due dates appear in Schedule calendar, creating visual time pressure.

### 6. Check Blocked Tickets Daily

**Blocked work is silent waste.** If you don't check:
- Dependencies fester
- Employees sit idle
- Deadlines slip

**Daily rhythm:**
1. Mission Control → check the **Blocked** metric
2. If > 0, click it to open the ticket board and read the Blocked column
3. Read block reason, unblock or reassign

### 7. Close Tickets Explicitly

**Don't let Done columns accumulate indefinitely.**

**Weekly review:**
1. Visit Done column
2. Verify deliverables
3. Close confirmed tickets
4. Reopen if incomplete

**Why:** Clean queues, accurate metrics, satisfied employees.

---

## Troubleshooting Tickets

### "Employee isn't responding on ticket"

**Diagnosis:**
1. Check employee status in Mission Control (Idle? Error? Blocked?)
2. Verify employee is in ticket participants list
3. Check if provider is enabled and connected

**Fix:**
- If Idle: Employee may have no capacity; comment "@employee-name" to wake explicitly
- If Error: Check provider connection, resolve error
- If not in participants: Add them to ticket

### "Ticket thread is truncated / old messages missing"

**Diagnosis:** Memory budget exceeded, oldest messages dropped

**Fix:**
1. Check the "Remembers:" line in the ticket
2. Increase **Context for every agent turn** in Settings → Agents → Memory
3. Ask employee to summarize and checkpoint key decisions

### "Ticket shows in wrong column"

**Diagnosis:** Status sync issue or drag-and-drop didn't register

**Fix:**
1. Refresh Tickets view (F5 or Cmd+R)
2. If still wrong, drag the card to the correct column to re-sync its status
3. Check Audit log to confirm status change was recorded

### "Can't find a ticket I created"

**Diagnosis:**
- Wrong workspace selected?
- Moved to another column?

**Fix:**
1. Check workspace switcher (top-left)
2. Look in every column, including Done
3. Check Audit log for ticket creation event

---

## Related Sections

- [Command Palette](#6-command-palette): Creating tickets via natural language
- [Task Planner](task-planner.md): AI-powered ticket decomposition and delegation
- [Projects, Goals & Schedule](#8-projects-goals--schedule): Linking tickets to initiatives
- [Chat & Conversations](#9-chat--conversations): Contrast with ticket threads
- [Files & Deliverables](#11-files--deliverables): Ticket attachments
- [Mission Control Dashboard](#5-mission-control-dashboard): Monitoring ticket queues

---

*Enhanced Tickets & Work documentation: 480+ lines vs. original ~100 lines*

## 8. Projects, Goals & Schedule

### Projects

**Projects** organize related work into cohesive initiatives.

**Creating a Project:**

1. Click **Projects** in the left rail
2. Click **Create Project**
3. Enter:
   - **Title**
   - **Description**
   - **Lead**
   - **Goal**
   - **Priority**
   - **Target date**
4. Click **Create Project**

**Project Card Shows:**
- Name and lead
- Target date, or "Overdue"
- A lamp when the priority is High or Critical

Drag a card between Planning, Active, Completed and Archived to change the project's status.

**Project Detail** (click a card to open it in a drawer):
- Description, lead, goal and dates
- Linked tickets, with a progress meter based on finished tickets
- **Edit** and **Delete**

### Goals

**Goals** define what the company is trying to achieve, measured by finished projects.

**Creating a Goal:**

1. Click **Projects** in the left rail
2. Click the **Goals** tab
3. Click **Create Goal**
4. Enter:
   - **Title**
   - **Description**
   - **Target date**
5. Click **Create Goal**
6. To link a project, edit the project and choose the goal there

**Goal Tracking:**
- Progress is the share of the goal's projects that are completed
- A progress meter and percentage on every goal
- A past target date shows in red

### Schedule Calendar

The **Schedule** tab in Projects shows one week at a time, with overdue entries above it and later ones below:

**What Appears:**
- **Ticket due dates** (automatic from tickets)
- **Project target dates** (from projects)
- **Goal target dates** (from goals)
- **Manual schedule items** (tasks, reminders, milestones)

**Creating Manual Schedule Items:**

1. Click **Schedule Work**
2. Enter:
   - **Title** and **Type**
   - **Start date** and time
   - **End date** and time (optional)
   - **Reminder date** and time (optional; the entry shows in your Queue at that time)
   - **Priority**
   - **Assignee** (optional; the employee is woken at the start time)
   - **Linked to** a ticket, project or goal (optional)
   - **Description**
3. Click **Schedule Work**

**Schedule Features:**
- **Previous**, **Today** and **Next** move between weeks
- Click an entry to see its details or open what it is linked to
- **Edit** changes an entry you scheduled, until it is marked done. The employee reads it as it is when the work starts
- Marking an entry done, deleting it, moving it or giving it to someone else calls off work that has not started
- Entries you scheduled can be deleted, after a confirmation
- Assigned employee wakes automatically at scheduled time
- A reminder shows in your **Queue** at its time and lights the Queue lamp. The Queue shows reminders of the workspace that is open. The reminder goes when you open it, mark all read, or mark the entry done. If Team-X is closed at that time, it shows at the next start

### Using Projects, Goals, and Schedule Together

**Recommended Workflow:**

1. **Plan**: Create a project with target date
2. **Decompose**: Point the project at a goal
3. **Execute**: Create tickets and add them to the project
4. **Track**: Monitor progress in the project drawer and on the Goals tab
5. **Coordinate**: Use Schedule to see all deadlines in one place

---

## 9. Chat & Conversations

### Chat Interface

**Opening Chat:**

- Click any employee in the **Team** rail on the right
- The chat drawer opens on the right side
- Type in the composer and press **Ctrl+Enter** to send

**Chat Thread Features:**

- **Streaming responses**: See tokens arrive in real-time
- **Tool calls**: The thread says when an employee uses a tool
- **Message history**: Full conversation persists
- **Thread types**:
  - **Direct threads**: 1:1 conversations with employees
  - **Ticket threads**: Multi-participant work discussions
  - **Copilot threads**: Read-only transcripts from agentic runs

### Thread Drawer

Access all conversations via the **Threads** button at the bottom of the **Team** rail, or open **Chat** in the left rail.

Threads are grouped by kind:

| Group | Description |
|-------|-------------|
| With you | 1:1 conversations |
| Tickets | Multi-participant ticket threads |
| Meetings | Meeting discussions |
| Between employees | Conversations between employees, which you can read but not write in |
| Copilot | Read-only transcripts of agentic runs |

### Chat vs. Ticket Threads

| Aspect | Chat Thread | Ticket Thread |
|--------|-----------|---------------|
| **Purpose** | Direct conversation, questions | Work execution, collaboration |
| **Participants** | You + one employee | You + assignee + participants |
| **Context** | Conversation history | Ticket description + linked files |
| **Waking** | Only you wake the employee | Your comment wakes the assignee and all participants |
| **Deliverables** | Informal responses | Formal outputs and artifacts |

### When to Use Chat vs. Tickets

**Use Chat for:**
- Quick questions
- Clarifications
- Status checks
- Informal collaboration

**Use Tickets for:**
- Durable work items
- Multi-employee collaboration
- Deliverables that need tracking
- Work that connects to larger goals

### Spelling and Editing

Team-X includes Chromium spelling in editable text areas:

- **Right-click** misspelled words for suggestions
- **Add to Dictionary** for custom terms
- Standard edit actions (Cut, Copy, Paste, Undo/Redo)

---

## 10. Meetings & Collaboration

### Meetings in Team-X

**Meetings** bring the team together with structured agendas and documented outcomes.

### Calling a Meeting

**Via Command Palette:**
```
Ctrl+K → "Call a meeting about the launch"
```
This starts a meeting with the first active employee alone, and the palette names them before you run it. To choose who attends, use the Meetings tab.

**Via Meetings Tab:**
1. Click **Meetings** in the left rail
2. Click **Call Meeting**
3. Enter:
   - **Agenda** (what should be decided)
   - **Attendees** (select several employees)
   - **Chair**
4. Click **Start Meeting**

The meeting opens in a drawer on the right. It carries on while the drawer is closed; click it in **Meetings** to open it again.

### What Happens During a Meeting

1. **Orchestrator Pauses**: No new agent work dispatches while meeting is live
2. **Status lamp**: The **Meetings** lamp at the bottom of the window is blue while a meeting is live
3. **Turn-Taking**: Everyone speaks once when the meeting starts, the chair first, and once more after each interjection
4. **Your Interjections**: Type in the meeting composer and click **Interject**, or press **Ctrl/Cmd+Enter**
5. **Minutes Generation**: Click **End Meeting**, then **End and write minutes**

### Meeting Structure

**During the Meeting:**
- Live thread shows all contributions
- Attendees speak one at a time and have no tools during the meeting
- You can interject at any time

**After the Meeting:**
- **Minutes** appear above the discussion with structured output:
  - Attendees
  - Key Points (summary of discussion)
  - Action Items
- **Audit Log** records the meeting

### Action Items

Action items are listed in the minutes. To track one, open **Tickets**, click **Create Ticket**, and copy the item in.

### Meeting Modes

- **All-hands**: Entire company participates
- **Team meetings**: Specific departments or groups
- **1:1s**: Direct conversations with structured records

### Best Practices

- **Have clear agendas**: "Review open tickets, align on priorities"
- **Limit attendees**: Invite only who's needed
- **Interject sparingly**: Let employees contribute first
- **End explicitly**: Click **End Meeting** and confirm to generate minutes
- **Follow up**: Convert action items to tickets for accountability

---

## 11. Files & Deliverables

### The File Vault

**Files** is the company vault for all documents and deliverables.

Open it with **Files** in the left rail.

**What's Stored:**

- **Operator uploads**: Documents you upload
- **Ticket attachments**: Files attached to tickets
- **Agent-created files**: Deliverables generated by employees
- **Meeting materials**: Agendas, minutes, related documents

### Supported File Types

**Text Documents:**
- `.txt`, `.md` (Markdown)
- `.csv`, `.json`
- `.html`

**Office Documents:**
- `.docx` (Word)
- `.xlsx` (Excel)
- `.pptx` (PowerPoint)

**Legacy Requests:**
- `.doc`, `.xls`, `.ppt` requests produce modern `.docx`, `.xlsx`, `.pptx`

### File Features

- **Search**: Full-text search in names, tags and the text of text files. Of a file that can hold passwords, added after v3.7.0, it knows only the name and tags
- **Integrity Checks**: SHA256 verification
- **Ticket Attachments**: Link files to specific tickets
- **Agent-Created Tagging**: Identifies AI-generated content
- **Artifact Provenance**: Links to Autonomy > Artifacts

### Agent-Generated Deliverables

When the workspace is on **Standard** or **Advanced**, employees can create files during work. A new workspace starts on **Safe**, where they write no files: choose another level in **Settings → Extensions** first.

**Ask in chat or on a ticket:**
- "Create a Markdown brief documenting the API"
- "Generate an Excel report of our Q2 spending"
- "Export the user guide as a PDF"

**Created files:**
- Written to employee workspace
- Copied to Files vault (when available)
- Tagged as `agent-created`
- Recorded in Artifacts with provenance

### Uploading Files

**To Attach to a Ticket:**
1. Upload the file in **Files** first
2. Open the ticket
3. Pick the file from **Attach a file from the vault**

**General Uploads:**
1. Click **Files** in the left rail
2. Click **Upload**
3. Select files
4. Files added to vault with metadata

### File Vault Features

- **Browse**: One table of files with type, size and date added
- **Search**: Find by whole words in names, tags and the contents of text files. [What it does not look into](./using-the-vault.md#searching)
- **Integrity**: Click a file, then verify that it has not changed
- **Show in folder**: Open the file's folder on this computer
- **Delete**: Remove a file (with confirmation)

---

## 12. Copilot: Proactive Intelligence

**Purpose:** Copilot is your proactive AI analyst. Instead of waiting for you to ask questions, it runs in the background, scans your company state, and surfaces insights about blocked work, cost anomalies, org gaps, workflow drift, and unusual patterns. Think of it as a always-on operations center that never sleeps.

### When to Use Copilot

| Use Copilot to... | Don't use Copilot for... |
|-------------------|--------------------------|
| Discover problems you didn't know existed | Immediate action (use Command Palette) |
| Get a birds-eye view of company health | Employee-specific 1:1 conversations |
| Identify trends over time | Creating work items (use Task Planner) |
| Explain anomalies in your data | Reading individual ticket details |
| Prioritize what needs attention | Real-time monitoring (use Mission Control) |

**The key difference:** Mission Control shows what IS happening. Copilot explains WHAT'S WRONG and WHAT TO DO ABOUT IT.

---

## Opening Copilot

### Three Access Methods

1. **Keyboard shortcut** (fastest): `Cmd+Shift+K` (macOS) or `Ctrl+Shift+K` (Windows/Linux)
2. **Top bar**: Click **Copilot**
3. **Dashboard panel**: In Mission Control, click **Open Copilot** (or **View all** with the count) in the Copilot insights panel

**What you see:**

```
┌─────────────────────────────────────────────────────────────────────┐
│ Copilot                                                   [Close]  │
│ 3 insights about this workspace                                    │
├─────────────────────────────────────────────────────────────────────┤
│ Category  All  Operational  Cost  Org  Workflow  Anomaly           │
│ Severity  All  Critical  Warning  Info                             │
├─────────────────────────────────────────────────────────────────────┤
│ Critical   OPERATIONAL                                  [Dismiss]  │
│ 7 tickets blocked > 48 hours                                       │
│ Seven tickets have been in blocked status for over 48 hours.       │
│ [View blocked tickets]                                             │
├─────────────────────────────────────────────────────────────────────┤
│ Warning    COST                                         [Dismiss]  │
│ Spend doubled in last hour vs. prior 6h average                    │
│ Current hour: $12.47 (2.3x normal).                                │
├─────────────────────────────────────────────────────────────────────┤
│ Info       ORG                                          [Dismiss]  │
│ Sarah Chen has 3x team average open tickets                        │
├─────────────────────────────────────────────────────────────────────┤
│ Export  This workspace  All workspaces        [Save ...] keys      │
├─────────────────────────────────────────────────────────────────────┤
│ Ask the Copilot                                             [Ask]  │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Insight Card Anatomy

Each insight card has consistent structure for quick scanning.

### Visual Elements

| Element | Location | Meaning |
|---------|----------|---------|
| **Severity lamp** | Top left | Critical (red), Warning (amber), Info (unlit), always with the word |
| **Category** | Beside the lamp | Operational, Cost, Org, Workflow, or Anomaly |
| **Title** | Below the lamp | One-line summary of the finding |
| **Detail** | 2-3 sentences | Context, evidence, what was observed |
| **Suggestion** | Optional | What you could do about it. It is a button when Team-X can run it, with every text it will use above it. A task for the agent asks you to confirm |
| **Dismiss** | Right | Remove this insight from the panel |

### Reading an Insight Card

**Example:**
```
Critical   OPERATIONAL                                  [Dismiss]
7 tickets blocked > 48 hours

Seven tickets have been in blocked status for over 48 hours.
This is 4× the normal blockage rate. Common blocker: API
dependency (3 tickets).

[View blocked tickets]
```

**How to interpret:**
1. **Severity**: Critical = needs your attention NOW
2. **Category**: Operational = workflow or execution issue
3. **Title**: 7 blocked tickets (quantified problem)
4. **Detail**: Context + magnitude (4× normal) + root cause hint (API dependency)
5. **Action**: Click to run the suggested step
6. **Dismiss**: Remove if already addressed or not relevant

---

## Insight Categories

### 1. Operational Insights

**What they surface:**
- Blocked tickets (count, duration, common blockers)
- Missed deadlines (tickets past due date)
- Unresolved threads (conversations with no human response)
- Stuck runs (agentic loops in "running" state too long)
- Runtime failures (external runtime errors, disconnects)

**Example insights:**
- "3 tickets blocked > 48 hours" (workflow stagnation)
- "5 tickets overdue by 7+ days" (deadline risk)
- "12 threads with no human response in 24h" (engagement gap)
- "2 agentic loops running > 30 minutes" (possible hang)

**When to act:** Same-day priority. Blocked work and stuck runs don't self-resolve.

### 2. Cost Insights

**What they surface:**
- Spend anomalies (unusual hour/day/week vs. baseline)
- Runaway loops (single run consuming excessive tokens)
- Provider cost comparison (cheaper alternatives available)
- Budget trajectory (projected overspend based on current rate)

**Example insights:**
- "Spend doubled this hour vs. prior 6h average" (sudden spike)
- "Agentic run consumed 15,000 tokens ($4.50)" (expensive query)
- "Ollama used 78% of tokens this week; consider shifting more work local" (cost optimization)
- "At current rate, monthly budget exhausted in 12 days" (budget risk)

**When to act:** Review cost insights daily. Spend spikes can exhaust budgets silently.

### 3. Org Insights

**What they surface:**
- Employee workload imbalance (overloaded vs. underutilized)
- Reporting gaps (employees with no manager or too many direct reports)
- Unassigned tickets (work with no owner)
- Role gaps (work that doesn't match any employee's expertise)

**Example insights:**
- "Sarah Chen has 14 open tickets, 3× team average" (overload)
- "3 employees have no manager assigned" (org gap)
- "7 unassigned tickets in backlog" (ownership needed)
- "No data-science skilled employees; 5 analytics tickets blocked" (role gap)

**When to act:** Review org insights weekly. Workload imbalance creeps up gradually.

### 4. Workflow Insights

**What they surface:**
- Process drift (recurring patterns that deviate from expected)
- Stale meetings (recurring meetings without minutes or action items)
- Repeated failures (same error type across multiple runs)
- Inefficient patterns (e.g., copilot repeatedly surfaces same insight)

**Example insights:**
- "4 of 5 daily standups ended without minutes" (process gap)
- "3 failed runs in a row reached their token limit" (repeated failure)
- "Insight 'blocked tickets' surfaced 5 times this week; consider root cause fix" (feedback loop)

**When to act:** Review workflow insights when you see them. Process issues compound over time.

### 5. Anomaly Insights

**What they surface:**
- Pattern breaks (statistically unusual events)
- Clustering of similar events (3 budget-exhausted in 10 minutes)
- Sudden state changes (employee went from 0 to 10 tickets in 1 hour)
- Unexpected correlations (cost spike correlates with specific employee)

**Example insights:**
- "Three budget-exhausted events in 12 minutes" (clustering anomaly)
- "Employee with 0 tickets suddenly assigned 8 in 5 minutes" (bulk assignment anomaly)
- "Cost spike coincides with new routine activation" (correlation anomaly)

**When to act:** Investigate anomalies immediately. They often indicate something new or broken.

---

## Severity Levels

### Critical (Red)

**Meaning:** Active failure, imminent risk, or dangerous condition

**Panel treatment:**
- Listed first
- Red lamp reading "Critical"

**Examples:**
- "7 tickets blocked > 48 hours" (work stagnation)
- "Spend rate will exhaust budget in 3 days" (budget crisis)
- "External runtime disconnected for 2+ hours" (operational failure)

**Response:** Same-day action required. Critical insights don't self-resolve.

### Warning (Amber)

**Meaning:** Slipping process, emerging risk, or anomaly worth attention

**Panel treatment:**
- Listed after Critical
- Amber lamp reading "Warning"

**Examples:**
- "3 tickets approaching due date within 24h" (deadline pressure)
- "Cost increased 40% this week vs. last week" (trend concern)
- "Employee with 2× normal open tickets" (workload imbalance)

**Response:** Review within 1-2 days. Warnings can become critical if ignored.

### Info (Unlit)

**Meaning:** Background observation, low-signal finding, or status update

**Panel treatment:**
- Listed last
- Unlit lamp reading "Info"

**Examples:**
- "No blocked tickets this week (new best!)" (positive signal)
- "5 tickets completed today, within normal range" (status update)
- "Monthly cost trending down 10% from last month" (positive trend)

**Response:** Informational only. No action required unless pattern changes.

---

## Copilot Settings

Access via **Settings → Agents → Copilot**:

### Core Settings

| Setting | Default | Range | Purpose |
|---------|---------|-------|---------|
| **Watch this workspace** | On | On/off | Master switch for all Copilot activity |
| **Minutes between checks** | `5` | 1-60 | How often the analyzer runs (cadence) |
| **Copilot topics** | All 5 on | Any subset | Which categories to surface (switch off to disable) |

### Category Weights

Each topic has a slider from 0.0x to 2.0x. All five start at 1.0x. Raise a topic to see more of it; lower it to see less.

**Adjust weights** based on your priorities:
- Cost-conscious org: Raise Cost
- Process-focused org: Raise Workflow
- Small org: Lower Org (fewer employees = less useful)

### Feedback Integration

Dismissing an insight takes one click and asks for no reason. When you keep dismissing the same category, Copilot may suggest a lower weight for it, for example "Reduce Cost insights to 0.8x?". Click **Apply** to accept or **Keep current** to leave the weight alone.

---

## Choosing Your Cadence

### Hardware and Provider Considerations

| Hardware | Provider | Recommended Interval | Rationale |
|----------|----------|---------------------|------------|
| **Local Ollama (7-8B)** | Any | 5 minutes (default) | Small models run quickly; 5min balances freshness vs. resource usage |
| **Local Ollama (14B+)** | Any | 5-10 minutes | Larger models slower; 10min reduces contention |
| **Cloud (Anthropic/OpenAI)** | Any | 2-3 minutes | Cloud providers fast; lower interval = fresher insights |
| **Tight budget** | Any | 30-60 minutes | Reduce Copilot token spend; insights still useful at lower cadence |
| **Large org (50+ employees)** | Any | 10-15 minutes | More employees = more analysis = slower runs |

### Activity-Based Tuning

| Org Activity | Recommended Interval | Rationale |
|--------------|---------------------|------------|
| **High (10+ runs/hour)** | 3-5 minutes | Fast-moving state needs frequent scanning |
| **Medium (3-10 runs/hour)** | 5-10 minutes | Balance between freshness and overhead |
| **Low (< 3 runs/hour)** | 10-30 minutes | Less state change = lower cadence sufficient |
| **After-hours** | 30-60 minutes | Overnight scanning less critical; reduce cost |

### Setting Your Interval

**Settings → Agents → Copilot → Minutes between checks**

**Start with default (5 minutes)** and adjust based on:
- How quickly you need to discover problems
- How much state change occurs between scans
- Your tolerance for Copilot token cost

**Rule of thumb:** Lower interval if you're actively monitoring and responding to insights. Raise interval if insights sit unactioned for days.

---

## Asking Copilot Questions

The **Ask the Copilot** field at the bottom of the Copilot drawer allows direct questions grounded in prior Copilot insights.

### How It Works

1. Type your question in natural language
2. Copilot searches through historical insights it has generated
3. The drawer closes and the grounded answer opens in the chat drawer, citing specific insights from the past

**Key difference from Command Palette:**
- Command Palette `complex_request` queries live database (employees, tickets, events)
- Copilot Ask queries **historical Copilot insights only** (not live database)

### Example Questions

| Question | What It Does |
|----------|--------------|
| "What's blocking the frontend team?" | Searches past insights for frontend blockages, synthesizes common blockers |
| "Show me cost trends for this week" | Aggregates cost insights from past 7 days, identifies patterns |
| "Which employees are overloaded?" | Reviews org insights, identifies consistently-overloaded employees |
| "Have we seen this anomaly before?" | Checks if similar anomaly was surfaced previously |
| "What were last week's critical insights?" | Lists all critical insights from the past 7 days |

### When to Use Ask Copilot

| Use Ask Copilot for... | Don't use for... |
|------------------------|------------------|
| Trend analysis over time | Live current state (use Mission Control) |
| Historical insight review | Database queries (use Command Palette) |
| Pattern recognition in insights | Real-time monitoring |
| "What did Copilot tell me last week?" | "What's happening right now?" |

---

## Copilot Workflow Integration

### Daily Copilot Rhythm

**Start of day:**
1. Open Copilot (`Cmd/Ctrl+Shift+K`)
2. Scan Critical insights (red lamp); these need action
3. Review Warning insights (amber lamp); prioritize by relevance
4. Dismiss Info insights if not relevant, or note positive signals
5. Use "Ask Copilot" to synthesize: "What changed since yesterday?"

**Throughout day:**
- New insights appear in the Copilot insights panel on Mission Control
- Address Critical insights immediately; defer Warnings if convenient

**End of day:**
1. Open Copilot, review any new insights
2. Check if Critical count increased or decreased
3. Dismiss resolved insights

### Weekly Copilot Review

**Dedicate 15 minutes to:**
1. Review all insights from past week (use Ask Copilot: "What were this week's insights?")
2. Identify patterns (same category surfacing repeatedly?)
3. Adjust category weights if needed
4. Check if dismissed insights warrant revisiting
5. Tune Copilot interval based on insight utility vs. token cost

### Copilot + Mission Control

**Use together for complete operational awareness:**

| Mission Control shows... | Copilot shows... |
|-------------------------|------------------|
| Live runs in progress | Historical patterns in runs |
| Current queue pressure | Workload trends over time |
| Today's cost so far | Cost anomalies vs. baseline |
| Blocked tickets now | Recurring blockage patterns |
| Employee status now | Employee workload trends |

**Workflow:**
1. Check Mission Control for current state
2. Check Copilot for trends and anomalies
3. Address Critical insights
4. Return to Mission Control to monitor resolution

---

## Copilot and the Improvement Loop

### Copilot Insights → Improvement Tickets

Copilot integrates with the Agent Self-Improvement Loop (Autonomy → Improve):

**How it works:**
1. Copilot surfaces an insight (e.g., "7 tickets blocked > 48 hours")
2. You dismiss it
3. Copilot tracks repeated dismissals for same issue
4. Improvement Loop detects pattern (same insight 5+ times)
5. Loop auto-creates correction ticket: "Investigate recurring ticket blockage pattern"

**Result:** Problems that Copilot flags repeatedly become visible tickets for permanent fixes.

### Feedback Category Tracking

Copilot tracks which categories you dismiss most often:

| Dismissal Pattern | Interpretation | Suggested Action |
|-------------------|----------------|------------------|
| Mostly Cost insights dismissed | Cost not a priority | Decrease Cost category weight |
| Mostly Workflow insights dismissed | Process noise | Decrease Workflow category weight |
| Mostly Critical insights addressed | Responsive to urgency | Keep settings as-is |
| Mostly Info insights dismissed | Info not useful | Filter the list to Critical or Warning |

**Adjust settings** based on your dismissal patterns to reduce noise.

---

## Export and Evidence

### Exporting Copilot Insights

**Why export?**
- Share with team (meeting prep, status reports)
- Archive for compliance (audit trail of proactive monitoring)
- Analyze trends over time (spreadsheet, BI tool)

**Export formats:**
- **CSV**: Spreadsheet-compatible, includes all fields
- **JSON**: Machine-readable, includes metadata

**Export steps:**
1. Open the Copilot drawer
2. Filter by category or severity if you want fewer insights; the file holds what the list shows
3. Under **Export**, choose **This workspace** or **All workspaces**
4. Click the **Save** button for the format you want

**Use cases:**
- Weekly ops report: Export CSV, filter by Critical, share in team meeting
- Compliance audit: Export JSON for full evidence trail
- Trend analysis: Export to spreadsheet, graph category distribution over time

---

## Copilot Best Practices

### 1. Don't Ignore Critical Insights

**Critical = non-optional attention.**

Even if you're busy, Critical insights indicate active problems. Dismissing without addressing causes:
- Continued operational degradation
- Budget overruns
- Employee burnout (overload)
- Missed deadlines

**Minimum response:** Acknowledge, triage, defer if appropriate.

### 2. Provide Feedback Consistently

**Copilot learns from you.**

Repeated dismissals of one category make Copilot suggest a lower weight for it. You decide whether to apply it.

**Result:** Copilot becomes more relevant to your org over time.

### 3. Tune Category Weights for Your Org

**Default weights aren't optimal for everyone.**

| Org Type | Should Increase | Should Decrease |
|----------|-----------------|-----------------|
| **Cost-conscious startup** | Cost | Org |
| **Process-driven enterprise** | Workflow | Anomaly |
| **Small team (< 10)** | None | Org |
| **High-security** | Anomaly | None |

### 4. Use Ask Copilot for Trend Analysis

**Copilot remembers what you forget.**

Instead of relying on memory:
- "What were last week's critical insights?"
- "Have we seen this cost spike before?"
- "Which employees are consistently overloaded?"

**Result:** Data-backed decisions instead of gut feel.

### 5. Balance Copilot with Mission Control

**Mission Control = NOW, Copilot = TRENDS.**

Use both for complete awareness:
- Mission Control tells you what's happening right now
- Copilot tells you what's wrong with the bigger picture

**Ratio:** Check Mission Control hourly, Copilot daily.

### 6. Set Interval Based on Actionability

**Lower interval ≠ better if insights sit unactioned.**

| Insight Response Time | Recommended Interval |
|-----------------------|---------------------|
| Within hours | 2-5 minutes |
| Within 1 day | 10-15 minutes |
| Within 1 week | 30-60 minutes |
| Rarely | Disable Copilot |

**Rule of thumb:** Match interval to your response speed.

---

## Troubleshooting Copilot

### "No insights showing"

**Diagnosis:**
- Copilot disabled in settings?
- First run (insights build over time)?
- Interval too long (nothing surfaced yet)?

**Fix:**
1. Check Settings → Agents → Copilot → **Watch this workspace**
2. Wait for first analysis run (interval minutes)
3. Lower interval temporarily to force immediate run

### "Same insight keeps appearing"

**Diagnosis:**
- Root cause not addressed
- Copilot hasn't learned this isn't relevant

**Fix:**
1. Address the underlying problem, or dismiss the insight
2. Apply the lower weight if Copilot suggests one
3. Check Improvement Loop for auto-created correction ticket

### "Insights feel noisy / not relevant"

**Diagnosis:**
- Category weights too high for your priorities
- Interval too low (minor fluctuations flagged)

**Fix:**
1. Decrease weights for noisy categories
2. Increase interval to 10-15 minutes
3. Dismiss what is not relevant, and apply the suggested weight

### "Copilot consuming too many tokens"

**Diagnosis:**
- Interval too low
- Large org (more employees/tickets = more analysis)
- High category weights (more insights generated)

**Fix:**
1. Increase interval (5 → 15 or 30 minutes)
2. Decrease category weights
3. Disable less-useful categories

---

## Related Sections

- [Mission Control Dashboard](#5-mission-control-dashboard): Real-time operations view
- [Autonomy Control Plane](#13-autonomy-control-plane): Agent improvement loop
- [Telemetry & Costs](#16-telemetry--costs): Detailed cost analysis
- [Copilot Service](copilot-service.md): Technical deep-dive on analyzer
- [Copilot UI](copilot-ui.md): User interface details

---

*Enhanced Copilot documentation: 320+ lines vs. original ~80 lines*

## 13. Autonomy Control Plane

**Purpose:** Autonomy is the governance and control plane for supervised autonomous execution. Mission Control shows you what's happening NOW. Autonomy explains WHY execution is allowed, HOW it's governed, and WHAT recurring systems are shaping your workload. Use Autonomy before launching unattended work, when troubleshooting failures, or when configuring governed automation.

### The Autonomy Philosophy

**Explicit over implicit:** Every autonomous action should have visible posture, bounded scope, and audit evidence.

**Governed, not silent:** Routines and runtimes don't hide in the background. They create visible tickets, require approvals, and record artifacts.

**Supervisable:** Operators can inspect, adjust, or stop any autonomous system at any time.

---

## Autonomy Subviews

Autonomy has 10 tabs, each governing a different aspect of autonomous execution. In the app they run Approvals, Budgets, Routines, Runtimes, Artifacts, Memory, Access, Improve, Bench, Doctor.

| Subview | Purpose | Use When... | Urgency |
|---------|---------|-----------|---------|
| **Doctor** | Health checks | Before unattended work, after major changes | Pre-flight |
| **Bench** | Scenario testing | Verifying autonomy mechanics work correctly | Validation |
| **Improve** | Self-improvement loop | After failures, stalls, or heavy sessions | Reactive |
| **Runtimes** | Execution profiles | Binding employees to explicit runtime posture | Configuration |
| **Routines** | Recurring loops | Scheduling repeated operations as visible work | Automation |
| **Budgets** | Spend governance | Managing cost ceilings and approval thresholds | Financial |
| **Approvals** | Decision queue | Reviewing authority, budget, planner, routine requests | Gatekeeping |
| **Artifacts** | Runtime outputs | Reviewing evidence from autonomous execution | Evidence |
| **Memory** | Long-run context | Inspecting thread digests, checkpoints, packing | Context |
| **Access** | Operator posture | Managing local, invited, and cloud-ready operators | Security |

---

## Doctor

### Purpose

Run Doctor to verify workspace health BEFORE launching unattended or long-running autonomous work. Think of it as a pre-flight checklist that catches configuration errors, missing dependencies, and governance blockers.

### What Doctor Checks

| Check Category | What It Verifies | Why It Matters |
|----------------|------------------|----------------|
| **Database integrity** | Tables exist, indexes valid, no corruption | Data loss prevention, query performance |
| **Recovery readiness** | Recent backup exists, not stale | Ability to recover from failure |
| **Runtime posture** | Active profiles bound correctly, no stale bindings | Employees have valid execution paths |
| **Secrets** | Provider API keys available in OS keychain | LLM providers can authenticate |
| **Provider health** | Connections working, models accessible | Agentic loops can execute |
| **MCP health** | Extension servers reachable, tools accessible | Agent tools can execute |
| **Budget blockers** | No hard stops active across any policy scope | Work won't be silently blocked |

Doctor also checks database tables, runtime sessions, held tickets, and working folders.

### Running Doctor

**Steps:**
1. Open **Autonomy → Doctor**; the checks run as the tab opens
2. Review the findings
3. After a fix, click **Check Again**

### Reading the Doctor Report

The report has two parts:

- **Findings**: each check that found something, with a title, what is wrong, and what to do about it. A lamp beside each finding reads Fix first, Look into, or Note.
- **Passed**: each check with nothing to report, with a green lamp reading Clear.

### Doctor Outcomes

| Result | Meaning | Next Steps |
|--------|---------|------------|
| **Every check in Passed** | Workspace healthy, ready for autonomous work | Proceed with confidence |
| **Look into** or **Note** | Non-critical issues found | Fix before unattended work OR accept risk |
| **Fix first** | Critical blockers present | Must fix before autonomous work |

### When to Run Doctor

**Pre-flight (before autonomous work):**
- Before enabling routines for overnight work
- Before launching long-running agentic tasks
- After major configuration changes (providers, extensions, settings)
- After restoring from backup

**Post-incident (after failures):**
- After runtime failures or disconnects
- After MCP server crashes
- After unexpected spend spikes
- After database errors

**Routine health (scheduled):**
- Weekly as part of operations rhythm
- Before major workspace changes
- After adding/removing employees

---

## Benchmarks

### Purpose

Benchmarks replay deterministic autonomy scenarios to verify that governance mechanics work correctly. Unlike Doctor (which checks current state), Benchmarks execute test scenarios and measure pass rates, duplicate-work prevention, recovery timing, spend, and artifact evidence.

### Benchmark Scenarios

| Scenario | What It Tests |
|----------|---------------|
| **One ticket, start to finish** | A ticket is claimed and completed |
| **Two workers, one ticket** | Only one worker gets the ticket |
| **Worker stops responding** | Stalled work is recovered |
| **Budget spent before the run** | A hard stop blocks work before it starts |
| **Budget spent during the run** | A hard stop ends work that is under way |
| **Secret is missing** | The run fails cleanly without its secret |
| **Blocked ticket handed on** | A blocked ticket is delegated |
| **Output waits for approval** | A deliverable is held for review |
| **Imported template, first routine** | A routine from a template runs |
| **Restart, then resume** | Work resumes from its checkpoint |

### Running Benchmarks

**Steps:**
1. Open **Autonomy → Bench**
2. Under **Set up**, choose the runtimes and scenarios; all are selected at first
3. Click **Run Benchmark**
4. Review **Results** when it completes

Runs are simulated, so nothing is charged.

### Reading Benchmark Results

The top row shows how many passed, average time, average recovery, work done twice, outputs recorded, and simulated spend. The table below has one row per scenario and one column per runtime, with a Pass or Fail lamp in each cell. Click a result to see its timing and evidence.

### Interpreting Failures

**Output waits for approval failure:**
- **Symptom:** Work executed without approval
- **Impact:** Governance bypassed, spending not controlled
- **Fix:** Review routine config, ensure approval gates enabled, check approval wiring

**Worker stops responding failure:**
- **Symptom:** Runtime didn't recover after failure
- **Impact:** Autonomous work stalls until manual intervention
- **Fix:** Check runtime profile restart configuration, verify external runtime health

### When to Run Benchmarks

**After configuration changes:**
- Budget policies updated
- Approval workflows modified
- Runtime profiles changed
- Routine templates edited

**Before scaling:**
- Before enabling new routines
- Before increasing concurrency
- Before adding external runtimes
- Before raising budget limits

**Periodic validation:**
- Weekly as part of governance review
- After Team-X updates
- After adding/removing extensions

---

## Improve (Agent Self-Improvement Loop)

### Purpose

The **Improve** subview runs the Agent Self-Improvement Loop, which turns operational failures, runtime errors, blocked work, and stale execution patterns into visible correction tickets. Instead of problems disappearing into logs, they become durable work items that the team can fix, prioritize, and track.

### What the Loop Detects

| Signal | Source | Threshold | What It Means |
|--------|--------|-----------|---------------|
| **Repeated work.failed** | Event log | 2+ failures. Work that somebody stopped does not count | Repeated execution failures |
| **Runtime execution failed** | Runtime events | Any runtime failure | External runtime crashed or errored |
| **Runtime session stale** | Runtime events | Any stale session | Runtime disconnected or hung |
| **Blocked tickets** | Ticket status | Any ticket in Blocked state | Work waiting on dependency |
| **Stale in-progress** | Ticket status | In-Progress > 48 hours | Ticket stuck, no progress |

### Running the Improvement Loop

**Steps:**
1. Open **Autonomy → Improve**
2. Click **Scan Now**
3. Review **This scan**: tickets opened, and tickets that were already open

### Reading the Improve Panel

- **This scan**: what the scan you just ran found. A lamp beside each pattern reads Ticket opened, Already open, or No ticket.
- **Open fixes**: improvement tickets that are not finished. Click one to open it.
- **Past scans**: earlier scans and how many tickets each one opened.

### Deduping Behavior

The loop prevents duplicate tickets for the same signal:

| Situation | Behavior |
|-----------|----------|
| **No existing ticket for signal** | Create new improvement ticket |
| **Open ticket exists for signal** | Skip, list in "existing tickets" |
| **Closed ticket exists for signal** | Create new ticket (problem recurred) |

**Labeling:** Improvement tickets carry the label `agent-improvement` and a label for the signal, such as `agent-improvement:blocked-tickets`. Labels show on the ticket card.

### When to Run the Improvement Loop

**After failures:**
- Runtime crashes or disconnects
- Repeated agentic loop failures
- Batch of work.failed events
- External runtime errors

**After stalls:**
- Blocked tickets accumulating
- Stale in-progress tickets (no movement)
- Routine not creating expected work

**Periodic review:**
- End of each work day
- After heavy autonomous sessions
- Weekly as part of operations rhythm

---

## Runtimes

### Purpose

**Runtimes** bind employees to explicit execution profiles. Without runtime profiles, employees use implicit execution (internal Team-X runtime). With profiles, you control:
- Which runtime engine an employee uses
- What tools and resources are available
- How failures are handled
- Whether execution is local, external, or always-on

### Runtime Profile Kinds

| Kind | Description | Use Case |
|------|-------------|----------|
| **Built-in** | Runs inside Team-X on the providers and models you have set up | Default for most employees |
| **Command line** | Starts a local program in a working directory | Employees run local tools or scripts |
| **HTTP** | Sends work to a runtime behind a URL | Hosted services |
| **Codex**, **Claude Code**, **Cursor** | Coding agents, reached by a launch command or an endpoint URL | Coding work |

### Creating a Runtime Profile

**Steps:**
1. Open **Autonomy → Runtimes**
2. Click **Create Runtime**
3. Enter a **Name**, choose the **Kind**, and fill in the fields that kind needs
4. Click **Create Runtime**
5. The runtime appears under **Profiles**

Click a runtime to edit it, run its health check with **Check Now**, take it out of use, or delete it. When you delete it, its employees work with their own provider from the next turn on, within your privacy limit, so choose that provider first.

### Binding Employees to Profiles

In **Autonomy → Runtimes**, find the employee under **Assignments** and choose a runtime.

**Effect:** Employee uses the chosen runtime for all future work.

**When a runtime is off:** An employee assigned to a runtime outside Team-X (every kind but **Built-in**) stops when that runtime is switched off or has no command or address. The message names the runtime. Nothing takes its place, because the employee's own provider would send the work somewhere else. Switch the runtime on, or choose another one or **None**. A **Built-in** runtime that is off leaves the employee their own provider.

### Viewing Runtime Posture

**Running now** lists sessions on runtimes outside Team-X. Each one has a lamp: Starting, Working, Idle, Blocked, Not responding, Failed, Offline, or Ended.

### When to Use Runtime Profiles

**Use Built-in when:**
- Employee needs basic LLM access
- No external tools required
- Default behavior is sufficient

**Use Command line, HTTP, or a coding agent when:**
- Employee runs a local program
- Employee connects to a hosted runtime
- Employee works through Codex, Claude Code, or Cursor

---

## Routines

### Purpose

**Routines** are recurring operating loops that materialize as visible work. Instead of hidden background automation, routines create explicit tickets that can be tracked, reviewed, and audited.

### Routine Anatomy

| Component | Purpose | Example |
|-----------|---------|---------|
| **Name** | Human-readable identifier | "Daily code review" |
| **Schedule** | When the routine runs | Every day at 09:00 |
| **Ticket** | The ticket it opens each time | Title, description, assignee, priority, labels |
| **Run on schedule** | On or off | Switch in the routine's details |

### Creating a Routine

**Steps:**
1. Open **Autonomy → Routines**
2. Click **Create Routine**
3. Enter:
   - **Name**: "Daily status report"
   - **Runs**: Every day, Every week, or Every few minutes, then the time, day, or minutes
   - **Ticket title** and **Ticket description**
   - **Assignee**, **Priority**, and **Labels**
4. Click **Create Routine**

Click a routine to see its history, run it at once with **Run Now**, edit it, or delete it.

### Routine Governance

Routines integrate with the Autonomy governance system:

| Governance Aspect | How It Applies |
|------------------|----------------|
| **Budgets** | Routine can have per-execution or monthly budget cap |
| **Approvals** | Routine can require approval before creating tickets |
| **Artifacts** | Tickets created by routine are tagged with routine ID |
| **Audit** | Each routine execution logs event with ticket IDs created |

### When to Use Routines

**Good use cases:**
- Daily status reports
- Weekly summary emails
- Periodic data cleanup
- Regular health checks
- Scheduled report generation

**Bad use cases:**
- One-off tasks (use Task Planner instead)
- Rapid-fire actions (minutes or seconds apart)
- Human-in-the-loop workflows (routines run unattended)

---

## Budgets

### Purpose

**Budgets** enforce spend governance with warnings, hard stops, and approvals. Prevent unexpected token spend, allocate costs to teams or projects, and require approval for exceeding limits.

### Budget Scopes

| Scope | What It Covers | Example Use |
|-------|----------------|-------------|
| **Company** | Total workspace spend | Overall monthly cap |
| **Employee** | Individual employee spend | Per-employee allowances |
| **Runtime** | External runtime spend, as far as the runtime reports its cost | Cap a runtime that is paid per call |
| **Routine** | Recurring operation spend | Limit routine token consumption |

### Budget Policy Structure

| Component | Purpose | Example |
|-----------|---------|---------|
| **Monthly limit** | Hard ceiling for spend | $100/month |
| **Warning threshold** | Alert before hitting limit | Warn at 80% ($80) |
| **Hard stop** | Block work when the limit is reached | Stop at $100 |
| **Approval line** | Work past this amount waits for your approval | Ask above $90 |
| **Ledger** | Complete spend history | Track all transactions |

### Creating a Budget

**Steps:**
1. Open **Autonomy → Budgets**
2. Click **Create Budget**
3. Enter:
   - **Applies to**: Company, employee, runtime, or routine
   - **Monthly cap, USD**: 100
   - **Warn at, percent**: 80
   - **Ask me above, USD**: optional; past this amount, work waits for your approval. Without it, the cap is final
4. Click **Create Budget**

**Enforce this budget** in the budget's details switches it on or off.

### Budget States

| State | Meaning | Effect |
|-------|---------|--------|
| **Within budget** (green) | Spend < warning threshold | No action needed |
| **Cannot count all** (amber) | The spend Team-X knows is below the warning threshold, but some runs this month had no known price | Work continues. Look at the bill of the provider or runtime |
| **Near the cap** (amber) | Warning threshold ≤ spend < cap | Alert shown, work continues |
| **Needs approval** (amber) | Spend is past the approval line | Work waits for your decision |
| **Cap reached** (red) | Spend ≥ cap | A company budget pauses the whole company; any other stops the work charged to it |
| **Off** (unlit) | The budget is not enforced | None |

**Work without a known price is not counted, so it never reaches a cap by itself.** It stops only when other work has reached the cap or the approval line. That is work on a model that is not in the price table of Team-X, unless the provider reports the cost, and work on an external runtime that does not report its cost. A runtime can [report it with each answer](../developer-guide/integration-guide.md#answering-as-an-external-runtime). The states below **Cannot count all** come first when they apply.

**With a flat subscription the budget stays amber for the whole month.** Work through a Codex or Claude Code subscription has no price for a single run, and as long as the runtime reports none, each run counts as one without a known price. A runtime of your own can send `"costUsd": 0` with each answer: then the work counts, as $0, and the budget is not amber because of it.

A pause ends by itself when its reason does: you raise or remove the budget, approve the spend, or a new month begins. If the budget changes or its cap is reached while a request waits, a new request takes its place. A reply that is already being written when a cap is reached is allowed to finish. A palette command or a Copilot analysis asks the budgets again before each model call: if one says no, it stops there and says why. What its finished calls cost counts at once.

Failed and stopped runs count too, because the provider bills them. When it had not reported a count yet, the amount is marked as an estimate. A model without a known price shows **No price**, and a total that contains one starts with **At least**.

### Reading the Budget Panel

- **This month**: total spend.
- **Waiting for approval**: shown when spend has passed an approval line. **Open Approvals** takes you to the decision.
- **Limits**: every budget with its state and how much is used. Click one for its details, or to edit or delete it.
- **Charges**: each finished run that cost money, and the budgets it was charged to.

### Budget Approval Workflow

When spend passes the approval line:

1. Work blocked, approval request created
2. Request appears in **Autonomy → Approvals**, and the **Approvals** lamp at the bottom of the window blinks
3. Operator reviews the spend and the budget
4. **Approve**: Work resumes
5. **Deny**: Work remains blocked, budget unchanged

A decision counts for the month it was asked in and for the line that was reached: work that goes on to reach the cap needs another. A request nobody decided expires when a new month begins, or when the budget changes so that it no longer asks. If the new month's spend passes the line too, a new request appears.

### When to Use Budgets

**Always use company budget:**
- Prevents runaway spend
- Provides overall cost visibility
- Required for financial governance

**Use employee budgets when:**
- Team has cost allocation
- Need to track individual usage
- Preventing one employee from consuming entire budget

**Use runtime budgets when:**
- External runtimes have variable cost
- Need to cap specific expensive operations
- Runtime provider charges by API call

**Use routine budgets when:**
- Routine runs frequently (hourly, daily)
- Routine cost is predictable
- Need to cap recurring automation spend

---

## Approvals

### Purpose

**Approvals** unify all governance decision queues into one inbox. Authority requests, budget overrides, planner confirmations, and routine changes all flow through Approvals for centralized operator review.

### Approval Types

| Type | Source | What It Requests | Decision Impact |
|------|--------|------------------|-----------------|
| **Authority** | Extension requesting access | Grant/deny filesystem, tool, or network access | Extension can/cannot use capability |
| **Budget** | Spend limit exceeded | Allow/deny budget override | Work can/cannot proceed |
| **Planner** | Write-side agentic action | Confirm/Reject ticket creation or delegation | Work created or cancelled |
| **Routine** | Routine change request | Allow/deny routine modification | Routine uses new config |

### The Approval Queue

The queue shows requests that are waiting. Use the filters to see the ones somebody decided, or one kind only. An expired request, which nobody decided in time, is under **All**. Each row has the request and a status lamp: Waiting, Approved, Denied, Dismissed, or Expired.

### Processing Approvals

1. Click a request to open it
2. Read what is asked and the reason given
3. (Optional) Add a **Reason**, which is kept with the decision in the audit log
4. Click **Approve**, **Deny**, or **Dismiss**

Requests are decided one at a time.

### Approval Best Practices

**DO:**
- Review each request individually
- Provide rationale for denials (helps requesters adjust)
- Approve authority requests only after verifying extension provenance
- Deny budget overrides if cheaper alternatives exist

**DON'T:**
- Approve all without review (defeats governance purpose)
- Deny without explanation (frustrates operators, no learning)
- Approve authority for unknown extensions (security risk)
- Let approval queue grow beyond 20 items (backlog creates resentment)

---

## Artifacts

### Purpose

**Artifacts** are runtime outputs and evidence captured from autonomous execution. When an external runtime creates a file, or a routine generates a report, the artifact is recorded with provenance: which employee/runtime created it, when, and what ticket context.

### Artifact Types

| Type | Source |
|------|--------|
| **Routine** | A ticket opened by a routine |
| **Runtime output** | The result of work on a runtime |
| **Decision** | An approval that was decided |
| **File** | A file in the vault |

### Reading the Artifacts Panel

The list shows every recorded output. Filter it by source. Click one to see the employee, ticket, and routine behind it, with keys to open the ticket or Files.

### Artifact Provenance

Every artifact tracks:
- **Creator**: Which employee or runtime created it
- **Timestamp**: When it was created
- **Ticket**: Which work item it relates to (if applicable)
- **Source**: Routine ID, runtime ID, or manual creation
- **Integrity**: SHA256 hash for verification

**Why provenance matters:**
- Verify who created what
- Trace artifacts to work items
- Audit autonomous execution
- Verify file integrity (hash comparison)

### When to Review Artifacts

**After routines run:**
- Verify reports generated correctly
- Check for unexpected outputs
- Validate file integrity

**After external runtime work:**
- Confirm deliverables created
- Verify output quality
- Check for execution errors

**Before accepting deliverables:**
- Review artifact content
- Verify against ticket requirements
- Confirm completion evidence

---

## Memory

### Purpose

**Memory** manages long-run context for threads. As conversations grow, raw message history becomes too large to send to LLMs on every turn. Memory uses digests (summaries) and checkpoints (resumable states) to keep context bounded while preserving critical information.

### Memory Components

| Component | Purpose | When It Matters |
|-----------|---------|-----------------|
| **Digest** | Condensed summary of conversation | Threads 20+ messages long |
| **Checkpoint** | Resumable state snapshot | Long-running agentic work |
| **Packed context** | Bounded context sent to LLM | Every turn after threshold |
| **Dropped history** | Old messages excluded from context | Very long threads (100+ messages) |

### Reading the Memory Panel

Choose a **Thread** at the top. The tab then shows:

- **Digest**: the summary of the thread, and whether it is up to date
- **Checkpoints**: one is left by each run when it finishes, stops, or is blocked
- **Sent with the next run**: the context the next run will get, how much of the token budget it uses, and what was cut to fit

**Open Chat** opens the thread itself.

### Memory Settings

Access via **Settings → Agents → Memory**:

| Setting | Default | Range | Effect |
|---------|---------|-------|--------|
| **Context for every agent turn** | 4,096 | 2,048, 4,096 or 8,192 tokens | Max context per turn |
| **Recent messages kept whole** | 12 | 2-50 | Recent messages sent verbatim |
| **Checkpoints listed** | 6 | 1-20 | How many checkpoints the Memory tab lists |

**Tuning for your use case:**
- **Short threads**: Default settings fine
- **Long collaborations**: Increase the context size and the recent messages kept whole
- **Cost-sensitive**: Decrease the context size

---

## Access

### Purpose

**Access** manages operator posture for the workspace: who can supervise locally, who is invited, and who is cloud-ready. This determines sharing, collaboration, and remote access permissions.

### Access Types

| Type | Meaning |
|------|---------|
| **This device** | Someone who uses Team-X on this computer |
| **Invited** | Someone who was invited to the workspace |
| **Cloud** | Set aside for a hosted service that does not exist yet |

### Reading the Access Panel

- **Operators**: who can supervise the workspace, their role, how they sign in, and what they approve and manage
- **Invites**: every invite, with a lamp reading Waiting, Accepted, Revoked, or Expired
- **Sharing**: how the workspace is shared, and the last export
- **Cloud link**: ids reserved for a hosted service. There is no service to link to yet

### Inviting Operators

**Steps:**
1. Click **Invite Operator**
2. Enter a **Name**, **Email**, and optional **Note**
3. Choose a **Role** and how they sign in
4. Click **Create Invite**
5. The invite appears under **Invites**, where you can accept it on this device or revoke it

### Access Roles

| Role | Permissions |
|------|-------------|
| **Owner** | Approves and manages everything |
| **Admin** | Approves budgets and authority, and manages routines and runtimes |
| **Operator** | Supervises work; approves and manages nothing |
| **Reviewer** | Reads and comments; approves and manages nothing |

---

## Autonomy Best Practices

### 1. Run Doctor Before Unattended Work

**Never** launch routines or long-running autonomous work without running Doctor first.

**Rationale:** Doctor catches configuration errors, missing dependencies, and governance blockers before they cause failures.

### 2. Use Benchmarks to Verify Changes

After modifying budgets, approvals, routines, or runtimes:
1. Run relevant benchmarks
2. Verify pass rates
3. Check for unexpected behavior
4. Only then enable for production

**Rationale:** Tests validate that changes work as intended.

### 3. Review Improvement Tickets Weekly

Improvement tickets accumulate. Weekly review:
1. Prioritize by severity
2. Assign owners
3. Track to completion
4. Close when resolved

**Rationale:** Prevents problem debt from accumulating.

### 4. Set Budgets Before Scaling

Before increasing concurrency, adding routines, or enabling expensive providers:
1. Set appropriate budgets
2. Configure approval gates
3. Test with small workload
4. Monitor for first week

**Rationale:** Prevents surprise costs from scaling.

### 5. Use Artifacts for Verification

Before accepting autonomous work as complete:
1. Review artifacts in Artifacts panel
2. Verify deliverables match requirements
3. Check file integrity (SHA256 hash)
4. Confirm ticket can be closed

**Rationale:** Autonomous work needs verification just like manual work.

### 6. Monitor Approvals Daily

Approval queue backlog causes frustration:
1. Check Approvals morning and afternoon
2. Process or delegate
3. Don't let queue exceed 20 items
4. Provide rationale for denials

**Rationale:** Fast approval cycles keep autonomous work flowing.

---

## Related Sections

- [Mission Control Dashboard](#5-mission-control-dashboard): Real-time operations
- [Copilot: Proactive Intelligence](#12-copilot-proactive-intelligence): Insights and improvement
- [Telemetry & Costs](#16-telemetry--costs): Detailed cost analysis
- [Extensions: Skills & MCPs](#14-extensions-skills--mcps): Runtime configuration
- [Settings & Configuration](#15-settings--configuration): Runtime and memory settings

---

*Enhanced Autonomy Control Plane documentation: 580+ lines vs. original ~150 lines*

## 14. Extensions: Skills & MCPs

### What Are Extensions?

**Extensions** expand Team-X capabilities:

- **Skills**: Pre-built agent behaviors and workflows
- **MCP Servers**: Model Context Protocol servers providing tools and resources

Access via **Settings → Extensions**.

### Skills

**Skills** are packaged agent behaviors you can install.

**Installing a Skill:**

1. Navigate to **Settings → Extensions**
2. Under **Skills**, click **Install skill**
3. Choose **Install from**:
   - **A folder**: choose or type a folder path
   - **A web address**: paste a public GitHub repository, folder or file, or a direct link to the manifest
   - Then click **Install skill**
4. The source must contain a `teamx-skill.json` or `team-x-skill.json` manifest. Team-X keeps its own copy of the manifest and the files it names, so later changes in the folder or at the address do not count. A file that a link brings in from outside the folder is refused, and so is a skill that asks for a permission with a sign or an emoji in its name, such as `!shell`
5. Read what it asks for, then switch it on. Until then its row says **Needs review**, and nothing of it reaches an employee
6. Approve or deny each permission it asks for under **Permission requests**. Switching a skill on approves none of them

Installing from a web address is not held against the privacy limit: Team-X asks that address for the files, and sends nothing of yours with the request.

**Which skills wait for you** depends on **New extensions**:

| | Waits for the switch |
|---|---|
| **Conservative** | Every skill |
| **Balanced** | Every skill that asks for a folder, or for more than reading files and searching the vault |
| **Autonomous** | None |

Under **Autonomous** a new skill or server is on at once, and Team-X writes no permission request for it. What it may do is still limited by the level and by roles.

From v3.7.0 on, a skill that waits is really off. Before that, under **Balanced**, its text was in use while its permissions still waited. The update switches a skill off in three cases:

- It waited while it was in use, and not every permission it asks for is approved.
- It asks for a folder, or for more than reading files and searching the vault, and Team-X never asked you about it. Up to v3.6.0 **Balanced** asked about folders and eight names only, and **Autonomous** never asks. What was never asked is now under **Permission requests**. While the mode is **Autonomous**, such a skill stays on. It stays on also when you choose another mode later. Switch it off yourself.
- It came with a workspace that v3.5.0 or an earlier version imported. Install it again.

A skill that came with an imported workspace has no files. Its row says so: install it again to use it.

**Skills Provide:**
- Custom behaviors for specific roles
- Domain expertise and workflows
- Tool integrations
- Specialized outputs

### MCP Servers

**MCP Servers** (Model Context Protocol) provide tools and resources to agents.

**Adding an MCP Server:**

1. Navigate to **Settings → Extensions**
2. Under **MCP servers**, click **Add server**
3. Choose **Start from**: a template, or your own settings. Enter the **Name**, how it **Runs**, then a **Command**, **Arguments** and **Environment** for a local server, or an **Address** for a remote one
4. Click **Add server**
5. Switch it on. Until then the row says **Needs review** and names the program it would start or the host it would connect to, and nothing starts or connects

The switch is your approval. A server that is on is on for every employee of the workspace, also after a restart. On the **Safe** and **Standard** levels employees get only those of its tools that do what the level allows, such as reading a file. For its other tools the workspace needs **Advanced**, unless the role of an employee names the server, as the role of the CEO does with Context7. Only when **New extensions** is set to **Autonomous** does a new server start at once. **Test connection** starts or reaches the server once and ends it again, also before you have added it. This is new in v3.7.0: v3.6.0 started every new server at once.

**Allow a program (local servers only):**

Team-X starts only programs you have listed, by full path. A bare name such as `npx` is refused, because it could resolve to someone else's program.

1. Open `mcp-allowlist.json` in the Team-X data folder (`%APPDATA%\Team-X\team-x` on Windows, `~/Library/Application Support/Team-X/team-x` on macOS, `~/.config/Team-X/team-x` on Linux)
2. Add the program:

```json
{
  "version": 1,
  "entries": [{ "command": "C:\\Program Files\\nodejs\\node.exe" }]
}
```

3. Enter the same path as the **Command** of the server

The list is read each time a server starts, so Team-X does not need a restart.

Add a `sha256` to an entry to accept only that exact file. The server is then refused after the program updates, until you change the value.

**Before you switch it on:**
- Know who made the program, or who runs the server. A local server is a program with your own rights on this computer: Team-X cannot limit what it does by itself
- A remote server receives what employees send to its tools
- What employees may do with its tools is set under [Authority Grants](#authority-grants)

### Authority Grants

**Authority** controls what extensions can do:

**Granting Authority:**
1. Open **Settings → Extensions** and find **Permission requests**, or open **Autonomy → Approvals**
2. Review each pending request
3. **Approve** or **Deny** it

A skill from an earlier version may ask for a folder by way of `..`, which leads somewhere else, or with characters that nobody sees, or for a permission with a sign or an emoji in its name. Such a request can only be denied.

**Extension permissions** sets what employees may do in the workspace, with the tools of extensions and with Team-X's own:

| Level | Allows |
|-------|--------|
| **Safe** | Read Documents |
| **Standard** | Read and write in Documents, Desktop and Downloads, run shell commands |
| **Advanced** | Everything, in any folder until you allow one |

Safe and Standard keep web pages closed, except for the CEO, whose role allows them. **Open web pages** opens them to everyone. A new workspace starts on **Safe**. One from before keeps what it has, which can be no level at all: then employees have what their role gives them.

**CEO may run shell commands** is on in every workspace. It decides whether the CEO has the shell and git, so they can check a build or read a log for themselves:

| | No level chosen | Safe | Standard | Advanced |
|---|---|---|---|---|
| **On** | Yes | No, Safe gives the shell to nobody | Yes | Yes |
| **Off** | No | No | No | No |

Off wins over everything else, including a permission given to the CEO by name, and it affects nobody but the CEO. Turn it off when the CEO should only plan, decide and delegate. A change counts from the CEO's next turn, and is written to the audit log. The CEO still cannot write files with the file tools: their role hands that work to the team. Commands can change files, so leave the switch off if the CEO must not change anything.

**What ends a command that never ends:** its own limit, which is 30 seconds unless the employee sets a longer one. A whole turn may take two minutes, so a command that needs more ends with the turn, and the reply names the tool that was still running: shell or git. **Stop** ends both at once.

**What you approve for an extension** comes on top of the level, and closes nothing else:

- It counts for every employee in this workspace, with all their tools, while the extension is on: a skill that may use the shell gives the shell to everybody
- It never lifts what a role denies or what you denied, and opens nothing inside a folder you closed
- It opens the folder the request names. If that folder is a link, it does not open what the link leads to

Only a level, a role, or a permission you set by hand is a limit. This is new in v3.7.0: before, one approved tool or folder closed all others to every employee. If you relied on that, choose **Safe** or **Standard**, or allow folders by name.

**Permissions in force** lists what has been granted, and **Remove** takes a permission away.

**Folder limits** count for every path in a call, also through a link or another spelling of the same folder. In a call to an MCP server, a relative path is refused, because it could lead anywhere. A network share such as `\\server\team` is refused until a limit allows it by name. Folder limits do not reach inside shell commands: an employee who has the shell can name any path in one, so keep the shell from anyone who must not see a folder.

**Authority Types:**
- **Filesystem access**: Read/write paths
- **Network access**: Allowed endpoints
- **Tool usage**: Which tools the extension can invoke
- **Data access**: What data it can read/write

### Extension Best Practices

- **Review before trusting**: Green connection ≠ safe
- **Principle of least privilege**: Grant minimum needed access
- **Monitor usage**: Check audit log for extension activity
- **Revoke when unused**: Remove authority from unused extensions

---

## 15. Settings & Configuration

### Settings Overview

Open **Settings** in the left rail. It has six tabs:

| Tab | What it holds |
|-----|---------------|
| **Providers** | Model services, retrieval, enhanced AI |
| **Agents** | Run limits, task planning, memory, Copilot |
| **Privacy** | Privacy tier, provider access, remote access |
| **Extensions** | Autonomy, skills, MCP servers, permissions |
| **Data** | Backup and restore, import, export, templates |
| **App** | Updates, performance, limits |

### Updater

Open **Settings → App → Updates**:
- Click **Check for updates**; Team-X only looks when you press this button
- Read the release notes
- Windows and Linux: click **Install and restart**
- macOS: Team-X cannot install an update by itself. Click **Open the download page** and download the disk image for your Mac: `arm64` for Apple Silicon, `x64` for Intel. Quit Team-X, open the image, and put Team-X into Applications in place of the old one. Your workspaces and settings stay: they are kept in `~/Library/Application Support/Team-X`, not in the app

### Runtime

Open **Settings → App → Performance**:

| Work at once | Behavior |
|--------------|----------|
| **Automatic** | Team-X picks one of the others from this hardware |
| **Lean** | Two jobs at once, for small or busy machines |
| **Hybrid** | Four jobs at once, on local and cloud providers |
| **Full** | Eight jobs at once, best with cloud providers |

**This machine** shows the detected processor cores, memory and graphics card.

### Privacy

**Privacy Tiers:**

| Tier | Data Location | Example Providers |
|------|--------------|-------------------|
| **Local Only** | Where your Local-tier providers run, normally your machine | Ollama |
| **Open-Source Cloud** | Third-party servers, open models | Groq, Together, Fireworks, Ollama's cloud models |
| **All Providers** | No limit, including proprietary models | Anthropic, OpenAI, Google |

**Set Privacy Maximum:**
1. Choose your max tier in Settings → Privacy; **Provider access** shows which configured providers it blocks
2. Every model call (runs, Copilot, Enhanced AI, minutes, the palette, retrieval embeddings, external runtimes) is checked at call time
3. A refused provider is not swapped for another: the run fails with a reason naming the provider and the fix, shown in the chat and on the timeline
4. Under **Local Only**, employees cannot open web pages, and an MCP server with a web address works only when it is on your network. After you raise the tier, switch such a server off and on to connect it again. A local MCP server is a program you allowed yourself: Team-X cannot see where it sends data
5. Under **Local Only**, models that run on Ollama's servers are refused, such as `gpt-oss:120b-cloud`. This is new in v3.7.0: v3.6.0 sends work to them. See [Ollama's cloud models](./configuring-providers.md#ollamas-cloud-models)

### RAG Configuration

**RAG** (Retrieval-Augmented Generation) looks up related messages, meeting minutes, tickets, goals, projects and files for each run and adds the best matches to the prompt. The Copilot can search them too.

**It does nothing until you set it up.** The switch is on in a new install, but nothing is looked up or sent until you choose an embedding provider and a model and restart Team-X. From then on, messages, meeting minutes, tickets, goals, projects and files, with their names and text, go to that provider, and employees and the Copilot can get passages of any file in the workspace, attached to a ticket or not. Of [a file that can hold passwords](./using-the-vault.md#files-that-can-hold-passwords), such as `.env`, `credentials.json` or `secrets.yaml`, the text stays out, and they get only the name. Your privacy limit applies to the embedding provider too.

**Restart Team-X after you choose another embedding provider or model, or change the key of the one you have.** The search index takes those when Team-X starts, and uses the old ones until then. When you switch that provider off or remove it, it gets no more texts from then on. Chats go on: tickets, goals, projects and file names are still matched by their words, but nothing is looked up by meaning. What is written in that time stays out of the index: once you use a provider again, press **Rebuild** in **Settings → Providers**, under **Search index**, to add it.

**Settings → Providers → Retrieval:**
- **Add context to prompts**: Turns retrieval on or off, after a restart
- **Embedding provider** and **Embedding model**: What makes the index. While one of them is automatic, nothing is looked up
- **Matches per run**: How many passages to look up
- **Match strictness**: How close a passage must be to count
- **Context size**: Tokens the added passages may use

**Use RAG When:**
- You have many documents in Files
- Agents need to reference your documentation
- You want ground-truthed responses

### Concurrency

**Settings → App → Limits** sets how many jobs run at once, and how many requests each type of provider gets at once:

| Provider | Default Cap |
|----------|------------|
| Ollama | 1 |
| Anthropic | 4 |
| OpenAI | 6 |
| Google | 4 |
| Groq | 10 |
| OpenRouter | 8 |
| Together | 6 |
| Fireworks | 6 |

**Adjust Based On:**
- Hardware capabilities (for local)
- Plan tier rate limits (for cloud)
- Budget constraints

### Permissions

**Permissions** control what employees may do in this workspace, with the tools of extensions and with Team-X's own.

**Set Permissions:**
1. Open **Settings → Extensions → Extension permissions**
2. Choose **Safe**, **Standard** or **Advanced**
3. Decide whether the **CEO may run shell commands**. This is on until you turn it off
4. Use **Allow another folder** to let employees use a folder. The first folder you allow closes all others

What each level allows is in [Authority Grants](#authority-grants).

What each operator may approve or manage is in **Autonomy → Access**.

### Agentic Loop Settings

**Settings → Agents → Run limits:**

| Setting | Default | Range | Purpose |
|---------|---------|-------|---------|
| **Steps per run** | 8 | 1-32 | Limit loop iterations |
| **Tokens per run** | 8000 | 500-50000 | Cumulative token budget |
| **Seconds per run** | 120 | 10-600 | Wall-clock deadline |

**Choosing Budgets:**
- **Local Ollama 7-8B**: Raise Steps per run to 12-16
- **Local Ollama 14B+**: Defaults work fine
- **Cloud providers**: Defaults fine
- **Investigative questions**: Raise Tokens per run to 20K-30K

### Planner Settings

**Task Planner** handles write-side work (project decomposition, delegation). Its settings are in **Settings → Agents → Task planning**: who may plan, tickets per plan, levels of subtasks, and failures before escalating.

**Guardrails:**
- Confirmation gates for destructive or write operations
- Approval requirements for large work
- Validation before execution

### Memory Settings

**Memory** controls long-run conversation context.

**Settings → Agents → Memory:**
- **Context for every agent turn**: How much context to include
- **Recent messages kept whole**: How many recent messages are sent verbatim
- **Checkpoints listed**: How many checkpoints Autonomy → Memory lists

**Use When:**
- Runs feel context-heavy
- You want faster context windows
- Long conversations need checkpoints for resumption

### Portability

**Portability** handles workspace import/export:

**Features:**
- Preview import packages
- Export workspaces as packages
- Save workspace templates
- Review sharing posture

**Export Package:**
1. Open **Settings → Data → Export**
2. Export the whole workspace, or save it as a template
3. Export creates a portable package file

**Import Package:**
1. Open **Settings → Data → Import**
2. Choose a package file, or enter a GitHub reference
3. Preview what will be imported
4. Configure:
   - New workspace name
   - Secret bindings for providers
5. Import

**What's Included/Excluded:**
- Included: Employees, org structure, goals, projects, tickets, runtimes, routines, budgets, extensions, settings
- Excluded: Conversations, comments, meetings, files, schedule, telemetry, the audit log, and API keys. A backup holds all of these except the keys

**After an import:**
- Everything that could act on its own is switched off: runtimes, routines, extensions and proactive mode. The preview lists each with what it would do, and you turn on what you want
- The workspace starts on the **Safe** permission level, whatever the package allows
- An employee assigned to a runtime outside Team-X cannot work until you switch that runtime on or choose **None** for them
- A provider that is not in **Settings → Providers** here is left out, with its model. The preview says how many employees had one
- MCP servers have to be set up again, because their commands and addresses are left out of packages

### Copilot Settings

See [Section 12: Copilot](#12-copilot-proactive-intelligence) for full Copilot configuration.

### Backup and restore

**Back up:** open **Settings**, **Data**, and press **Create backup**. The backup is a folder that holds the database, every vault file and a manifest. API keys stay in the system keychain and are not in it.

**Restore:** find the backup in the same list, press **Restore**, then **Replace and restart**. Everything newer than the backup is replaced. Team-X restarts to finish. If the backup is damaged, nothing is changed.

Team-X does not make backups on its own. Make one before an update, an import or deleting a workspace, and keep a copy off this machine. See [Backup and Restore](./backup-and-restore.md) for where backups are kept and how to move to another machine.

---

## 16. Telemetry & Costs

### Telemetry Overview

**Telemetry** provides visibility into system usage, costs, and performance.

Open **Telemetry** in the left rail.

### Telemetry Views

**Company:**
- All-time runs, tokens, spend, average latency and tool calls
- Tokens per day and spend per day

**Employees:**
- Per-employee runs and costs

**Cost:**
- Spend by provider
- Spend by model
- Totals for the period you choose

### Metrics Tracked

**Run Metrics:**
- Total run count
- Total tokens used
- Total cost incurred
- Average latency
- Success/failure rate

**Token Metrics:**
- Input vs output tokens
- Tokens by model
- Tokens by provider
- Cost per thousand tokens

**Latency Metrics:**
- Time to first token
- Total run duration
- Provider latency comparison

### Using Telemetry

**Monitoring Costs:**
- Check daily usage in Company Telemetry
- Review cost breakdown before scaling
- Identify expensive employees or operations

**Optimizing Performance:**
- Compare latency across providers
- Identify slow employees or operations
- Adjust runtime strategy based on data

**Budget Planning:**
- Project future spend based on trends
- Identify cost anomalies
- Track spend against budgets

### Telemetry Best Practices

- **Review regularly**: Check costs weekly
- **Set budgets**: Use Autonomy → Budgets to enforce limits
- **Optimize providers**: Switch between providers based on cost/speed needs
- **Monitor latency**: High latency affects user experience

---

## 17. Audit Trail

### Audit Overview

**Audit** is the complete, append-only evidence trail of everything that happens.

Open **Audit** in the left rail.

### Event Types

**Company Events:**
- Company created, updated, archived, deleted
- Workspace linking, unlinking

**Employee Events:**
- Employee hired, fired, promoted
- Manager changed

**Ticket Events:**
- Ticket created, updated, closed, reopened
- Assignee changed
- Participants added/removed

**Project Events:**
- Project created, updated, deleted
- Goals added, updated, completed

**Meeting Events:**
- Meeting called, ended
- Minutes generated
- Action items created

**Chat Events:**
- Messages sent
- Threads created

**Command Events:**
- Commands executed
- Command parsed

**Work Events:**
- Work completed
- Work failed, or stopped

**Copilot Events:**
- Analysis run
- Insights surfaced, dismissed, expired
- Weights changed

**Runtime Events:**
- Runtime sessions started, ended
- Checkouts created, released
- Heartbeat received, missed

**Authority Events:**
- Extensions installed, updated, removed
- Authority requested, granted, revoked

**Budget Events:**
- Policies created, updated, deleted
- Warnings triggered
- Hard stops hit

**Approval Events:**
- Approvals requested, approved, denied

### Audit Features

**Filtering:**
- Filter by event type
- Filter by date range
- Filter by who did it

**Export:**
- **Export CSV** or **Export JSON** saves the filtered events to your Downloads folder

### Reading Audit Events

Each event shows:
- **Timestamp**: When it occurred
- **Event**: What happened, with a status lamp
- **Who**: The person or employee behind it
- **Details**: A short summary; click the row for the full event data

### Audit Best Practices

- **Investigate issues**: Use audit to trace root causes
- **Verify compliance**: Check authority changes and approvals
- **Track patterns**: Identify recurring problems
- **Export evidence**: Create records for reviews

---

## 18. Troubleshooting

### Common Issues

**"Employees don't respond to chat"**

Check:
1. Is a provider enabled? (Settings → Providers)
2. Is the provider working? (**Configure**, then **Test connection**)
3. Is the employee a ticket participant? (Ticket thread wakes only participants)
4. Is the provider API key valid?

**"Agent on ticket doesn't wake after I comment"**

Verify:
1. Is the employee in the ticket's participant section?
2. Did you remove them from the ticket? They stay off it until you add them again or give them the ticket
3. Is the workspace archived, or does a budget wait for your decision? (Autonomy → Approvals)

**"Extension appears installed but doesn't work"**

Review:
1. Is it switched on in **Settings → Extensions**? **Needs review** means that it waits for you
2. Were its permission requests approved?
3. Is it set up correctly?

**"Workspace feels empty"**

Confirm:
1. Providers configured and enabled?
2. Employees hired?
3. Real work surfaces exist (tickets, projects, goals)?

**"Copilot never produces insights"**

Check:
1. Is Copilot enabled? (Settings → Agents → Copilot)
2. Is the interval reasonable? (Default 5 min)
3. Are topics switched on? (Switching the last one off switches all of them back on)
4. Check audit for `copilot.analyzed` errors

**"Reached the limit of steps per run"**

Adjust:
1. Increase **Steps per run** (Settings → Agents → Run limits)
2. Increase **Tokens per run**
3. Switch to faster provider

**"The classifier doesn't understand me"**

Below 0.5 confidence, the palette routes to `complex_request`:
- You'll still get an answer, just via the agentic loop
- Try rephrasing with recognized verbs: "hire", "fire", "assign", "create", "close", "call", "end", "show", "find"

### Diagnostic Tools

**Autonomy Doctor:**
Run before autonomous work to catch issues early:
1. Open **Autonomy → Doctor**; the checks run as the tab opens
2. Review the findings
3. Click **Check Again** after a fix

**Audit Log:**
Trace root causes:
1. Navigate to **Audit**
2. Filter by relevant event types
3. Follow the event chain to understand what happened

**Telemetry:**
Identify resource issues:
1. Navigate to **Telemetry**
2. Check provider performance
3. Review employee-specific metrics

### Getting Help

If issues persist:
1. Check this user guide's relevant sections
2. Run Autonomy Doctor
3. Review audit trail for error events
4. Export diagnostics for support

---

## 19. Best Practices

### Workspace Organization

**Start Simple:**
1. Hire a CEO first for strategic direction
2. Add specialists as needed (engineer, designer, etc.)
3. Build depth before breadth

**Use Hierarchies:**
- Officers set strategy
- VPs own functions
- Managers own teams
- ICs execute

**Match Roles to Goals:**
- If shipping an MVP: Hire engineers, a PM, and QA
- If analyzing data: Hire data scientists and analysts
- If designing: Hire designers, copywriter, brand specialist

### Work Management

**Use Tickets for:**
- Durable work items
- Multi-employee collaboration
- Work that connects to larger goals
- Deliverables with deadlines

**Use Chat for:**
- Quick questions
- Clarifications
- Status checks
- Informal collaboration

**Create Projects for:**
- Related initiatives
- Time-bound initiatives
- Cross-functional work

**Set Goals for:**
- Measurable outcomes
- Target dates
- Quantifiable achievements

**Use Schedule for:**
- Coordination of deadlines
- Reminders and wakeups
- Time-sensitive tasks

### Cost Management

**Optimize Provider Choice:**
- Use local models for simple tasks
- Use cloud models for complex reasoning
- Match model tier to task complexity

**Set Budgets:**
- Company-wide caps for total spend
- Employee caps to limit individual usage
- Runtime and routine caps for external work

**Monitor Telemetry:**
- Check costs weekly
- Review per-employee spend
- Identify expensive operations

### Security & Authority

**Review Authority Requests:**
- Check what extensions can access
- Grant minimum needed access
- Revoke unused authority

**Use Privacy Tiers:**
- Local Only: Maximum privacy, only providers in the Local tier, and (new in v3.7.0) none of Ollama's cloud models
- Open-Source Cloud: Community models, third-party servers
- All Providers: Includes proprietary models; data leaves your machine

**Back Up Regularly:**
- Before major changes
- Before updates
- Store externally for disaster recovery

### Team Collaboration

**Clear Communication:**
- Write clear ticket descriptions
- Provide context in chat
- Use meetings for alignment

**Use Meetings Effectively:**
- Have clear agendas
- Invite only who's needed
- Convert action items to tickets

**Leverage Participants:**
- Add relevant expertise to tickets
- Comment on the ticket to wake everyone who has worked on it
- Use participant selector to include right people

### Autonomy & Governance

**Run Doctor First:**
- Before unattended work
- After major changes
- When issues arise

**Use Benchmarks:**
- Verify autonomy behavior
- Test before deploying routines
- Maintain confidence in system

**Review Approvals:**
- Check for pending authority/budget requests
- Approve or deny with rationale
- Track decision patterns

### Long-Running Work

**Monitor Memory:**
- Check digests for context drift
- Use checkpoints for resumable state
- Adjust memory settings for context needs

**Use Routines:**
- Schedule repeated operations
- Automate regular maintenance
- Materialize visible work

**Track Artifacts:**
- Review outputs from autonomous runs
- Verify deliverable quality
- Maintain evidence trail

---

## 20. Keyboard Shortcuts

### Global Shortcuts

| Action | Windows/Linux | macOS |
|--------|---------------|-------|
| **Open Command Palette** | `Ctrl+K` | `Cmd+K` |
| **Open Copilot** | `Ctrl+Shift+K` | `Cmd+Shift+K` |
| **Close dialog/palette** | `Esc` | `Esc` |
| **Press the focused button** | `Enter` or `Space` | `Return` or `Space` |

### Navigation Shortcuts

There are no per-view navigation chords; view switching goes through the
command palette (`Ctrl/Cmd+K`), either in plain language ("show telemetry")
or with the deterministic slash commands:

| Command | Destination |
|---------|-------------|
| `/show dashboard` | Mission Control dashboard |
| `/show tickets` | Ticket board |
| `/show projects` | Projects (Board / Goals / Schedule) |
| `/show meetings` | Meetings |
| `/show telemetry` | Telemetry |
| `/show files` | File vault |
| `/show audit` | Audit log |
| `/show autonomy` | Autonomy |
| `/show org` | Org chart |
| `/show chat` | Chat |
| `/show models` | Models |
| `/show settings` | Settings |
| `/show user-guide` | User Guide |

### Editing Shortcuts

| Action | Windows/Linux | macOS |
|--------|---------------|-------|
| **Send message** | `Ctrl+Enter` | `Cmd+Return` |
| **New line in composer** | `Enter` | `Return` |
| **Navigate history** | `ArrowUp`/`ArrowDown` | `ArrowUp`/`ArrowDown` |
| **Select all** | `Ctrl+A` | `Cmd+A` |
| **Copy** | `Ctrl+C` | `Cmd+C` |
| **Paste** | `Ctrl+V` | `Cmd+V` |
| **Undo** | `Ctrl+Z` | `Cmd+Z` |
| **Redo** | `Ctrl+Y` / `Ctrl+Shift+Z` | `Cmd+Shift+Z` |

### Dashboard Shortcuts

| Action | Shortcut |
|--------|----------|
| **Toggle Agent runs panel** | Click **Agent runs** |
| **Toggle Employee queues panel** | Click **Queues** |
| **Reset layout to default** | Click **Reset** |
| **Open a run's thread** | Click the run |
| **Open an employee's chat** | Click **Chat** in the employee's row |
| **Navigate dashboard subviews** | Click the tabs |

---

## Quick Reference

### First 5 Minutes

1. Enable a provider (Settings → Providers)
2. Chat with an employee (click a name in the Team rail)
3. Create a ticket (Ctrl+K → "File a ticket...")
4. Check Mission Control (should show live activity)
5. Review Copilot insights (Ctrl/Cmd+Shift+K)

### Essential Tabs

| Tab | Primary Purpose | Key Action |
|------|-----------------|------------|
| **Dashboard** | See what's happening | Monitor operations, check queues |
| **Autonomy** | Govern execution | Doctor, budgets, approvals, runtimes |
| **Org** | Manage workforce | Hire, fire, promote, org chart |
| **Projects** | Organize work | Create projects, goals, view schedule |
| **Tickets** | Track work | Kanban board, create/assign work |
| **Meetings** | Collaborate | Call meetings, review minutes |
| **Chat** | Communicate | Direct conversations, threads |
| **Files** | Store documents | Upload, search, verify, agent files |
| **Telemetry** | Measure performance | Costs, usage, latency |
| **Audit** | Review evidence | Full event log, filtering, export |
| **Models** | Run local models | Library, discover, endpoints, runtime |
| **Settings** | Configure system | Providers, agents, privacy, extensions, data, app |

### Core Concepts

- **Workspaces**: Isolated environments for different teams/companies
- **Employees**: AI agents with role specifications
- **Tickets**: Durable work items with kanban tracking
- **Projects**: Organize related work into initiatives
- **Goals**: Measurable outcomes with targets
- **Meetings**: Structured collaboration with minutes and action items
- **Chat**: Direct conversations and thread management
- **Files**: Document vault with agent-generated deliverables
- **Copilot**: Proactive insights and pattern detection
- **Autonomy**: Governance for supervised execution
- **Extensions**: Skills and MCPs that expand capabilities
- **Telemetry**: Usage and cost analytics
- **Audit**: Complete evidence trail

---

## Need More Help?

- **In-App User Guide**: Click **User Guide** at the bottom of the left rail for role-based onboarding
- **Audit Trail**: Review specific events to understand what happened
- **Autonomy Doctor**: Run diagnostics to catch configuration issues
- **Command Palette**: Ask Team-X questions directly via `Ctrl+K`

---

**Version**: 1.0
**Last Updated**: 2026-12-31
**Product Phase**: Phase 6
**Release**: Current as of v3.7.1 (2026-12)
