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
| **Live runs** | Agentic loops currently in progress (command-palette, task-planner, copilot-ask) | 0-5 for small orgs | Sustained >10 indicates heavy concurrent work |
| **Open work** | Unfinished tickets across all employees | < 5x employee count | Sustained >10x = hire more or reassign |
| **Blocked** | Tickets in blocked status awaiting resolution | < 10% of active tickets | Rising blockage = dependency or authority issue |
| **Approvals** | Approvals waiting on you, or the number of budget alerts | 0 | Anything above 0 is waiting for a decision |

Three related numbers are elsewhere. **Working**, at the top of the Team rail, counts employees who are busy right now. The **External runtimes** panel lists runtime sessions. **Today**, in the top bar, is today's spend; click it to open Telemetry.

### Reading the Metrics Together

**Scenario 1: Healthy Execution**
```
Live runs: 2  | Team rail: Working 3 of 8
Open work: 12  |  Blocked: 0  |  Today: $0.47
```
→ Work is flowing, no blockages, cost is reasonable. No action needed.

**Scenario 2: Queue Saturation**
```
Live runs: 0  | Team rail: Working 1 of 8
Open work: 47  |  Blocked: 12  |  Today: $0.12
```
→ Employees stuck, queue not moving. Check: (1) Provider enabled? (2) Blocked tickets clearing? (3) Employee status errors?

**Scenario 3: Spend Spike**
```
Live runs: 8  | Team rail: Working 7 of 8
Open work: 23  |  Blocked: 2  |  Today: $14.82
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
Open: ████████ (8)     In-Progress: ███ (3)     Blocked: █ (1)     Done: ██████ (6)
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

- [Command Palette](06-command-palette.md#6-command-palette): Creating work via natural language
- [Tickets & Work](07-tickets-and-work.md#7-tickets--work-management): Managing durable work items
- [Copilot: Proactive Intelligence](12-copilot.md#12-copilot-proactive-intelligence): Understanding insights
- [Autonomy Control Plane](13-autonomy-control-plane.md#13-autonomy-control-plane): Governance and runtime health
- [Troubleshooting](../comprehensive-user-guide.md#18-troubleshooting): Symptom-based debugging

---

*Enhanced Mission Control documentation: 350+ lines vs. original ~85 lines*
