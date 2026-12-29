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

**See also:** [Agentic Loop documentation](../agentic-loop.md) for full technical details.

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

**See also:** [Task Planner documentation](../task-planner.md) for write-side tool details.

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

- [Agentic Loop](../agentic-loop.md): Complex request technical details
- [Task Planner](../task-planner.md): Write-side agentic decomposition
- [Tickets & Work](07-tickets-and-work.md#7-tickets--work-management): Managing created tickets
- [Mission Control Dashboard](05-mission-control.md#5-mission-control-dashboard): Viewing command history

---

*Enhanced Command Palette documentation: 320+ lines vs. original ~80 lines*
