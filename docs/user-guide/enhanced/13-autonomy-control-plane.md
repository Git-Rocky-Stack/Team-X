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
| **Repeated work.failed** | Event log | 2+ failures | Repeated execution failures |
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

Click a runtime to edit it, run its health check with **Check Now**, take it out of use, or delete it. The work of its employees stops while it is off. When you delete it, they work with their own provider from the next turn on, within your privacy limit, so choose that provider first.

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

**Work without a known price is not counted, so it never reaches a cap by itself.** It stops only when other work has reached the cap or the approval line. That is work on a model that is not in the price table of Team-X, unless the provider reports the cost, and work on an external runtime that does not report its cost. A runtime can [report it with each answer](../../developer-guide/integration-guide.md#answering-as-an-external-runtime). The states below **Cannot count all** come first when they apply.

**With a flat subscription the budget stays amber for the whole month.** Work through a Codex or Claude Code subscription has no price for a single run, and as long as the runtime reports none, each run counts as one without a known price. A runtime of your own can send `"costUsd": 0` with each answer: then the work counts, as $0, and the budget is not amber because of it.

A pause ends by itself when its reason does: you raise or remove the budget, approve the spend, or a new month begins. A reply that is already being written when a cap is reached is allowed to finish. A palette command or a Copilot analysis asks the budgets again before each model call: if one says no, it stops there and says why. What its finished calls cost counts at once.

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

The queue shows requests that are waiting. Use the filters to see decided ones, or one kind only. Each row has the request and a status lamp: Waiting, Approved, Denied, or Dismissed.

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

- [Mission Control Dashboard](05-mission-control.md#5-mission-control-dashboard): Real-time operations
- [Copilot: Proactive Intelligence](12-copilot.md#12-copilot-proactive-intelligence): Insights and improvement
- [Telemetry & Costs](../comprehensive-user-guide.md#16-telemetry--costs): Detailed cost analysis
- [Extensions: Skills & MCPs](../comprehensive-user-guide.md#14-extensions-skills--mcps): Runtime configuration
- [Settings & Configuration](../comprehensive-user-guide.md#15-settings--configuration): Runtime and memory settings

---

*Enhanced Autonomy Control Plane documentation: 580+ lines vs. original ~150 lines*
