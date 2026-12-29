# Task Planner

The Task Planner is Team-X's write-side agentic surface. M31 gave the agentic loop six read-only query tools; it could observe your company state and ground answers in real data. M32 adds a **write-side set** to them: three tools that decompose a project into a tree of subtasks, delegate each subtask to the best-fit employee using a deterministic workload-scoring function, and review deliverables once tickets are closed. Same loop scheduler. Same `system-agent` seat. Same step-log palette UI. More tools, and an extra confirmation gate.

You don't trigger the planner directly. You ask the palette a write-shaped question (*"decompose the Q2 launch into tickets and assign owners"*, *"delegate the auth-rewrite subtask to whoever has bandwidth"*, *"review the design system audit and mark it approved"*) and the classifier routes to the agentic loop. When your request has one of the phrases listed under [Write-side gate](#write-side-gate), you are asked to confirm before the run starts; the first two of these three have one. Whatever the words were, a delegated subtask waits in **Autonomy > Approvals** until you approve it.

## Overview

- **Decompose, delegate, review**: three write-side tools running on the M31 agentic-loop harness. Decomposition is the planner's job; delegation finds the best employee using a no-LLM scoring function; review closes the loop on a deliverable
- **You decide who may plan**: every employee has the three tools, but `decompose_project` refuses anyone below the level in **Who may plan** (Management by default). The system-agent, which runs `complex_request` for you, may always plan. The check is code, not a line in the prompt
- **Nothing is delegated behind your back**: `delegate_subtask` puts a request in **Autonomy > Approvals**. The ticket is created, and the employee starts, when you approve it
- **Deterministic workload scoring**: `delegate_subtask` picks an assignee with a four-term scoring function (role-fit, load, availability, past performance) with locked weights. No LLM call, no non-determinism, fully auditable
- **Confirmation gates**: the palette asks you to confirm a run when your request has one of a few phrases, under an amber **Needs you** lamp. Destructive structured commands like `fire_employee` ask too, with a red **Confirm** button. You see your request and can Cancel before any write fires
- **Six new event types** on the append-only `events` bus (`plan.proposed`, `task.delegation_pending`, `task.delegated`, `task.escalated`, `review.requested`, `review.completed`) plus three new step-card kinds in the palette (`ticket_created`, `delegation_made`, `review_pending`)
- **File deliverables fit the same review loop**: employees can create `txt`, `md`, `csv`, `json`, `html`, `docx`, `xlsx`, and `pptx` files from assigned work; vault-backed outputs appear in Files and Artifacts before review
- **Honors every existing invariant**: provider router is the only LLM touch-point, orchestrator is the only scheduler, append-only event stream, zero phone-home, OS keychain for secrets

## When the Planner Triggers

The classifier routes to the agentic loop on the same `complex_request` path M31 documented. Every run on that path has the planner tools beside the reading ones, and the model decides which it calls. The words of your request do not change that. Two things are checked in code:

1. **May the actor plan?** `decompose_project` refuses anyone below **Who may plan**. The hidden `system-agent` always may
2. **Are you asked first?** The main process looks for the phrases listed under [Write-side gate](#write-side-gate) and asks you to confirm before it starts the run

The loop itself is the same `createAgenticLoop` factory M31 ships. The only difference is the tool set the composition root injects when it builds the registry per run.

| Example Prompt | Route | Gate |
|----------------|-------|------|
| "Decompose the Q2 launch project into tickets" | Agentic loop with planner tools | Write-side confirmation |
| "Delegate the login bug to whoever has the lowest open-ticket count" | Agentic loop with planner tools | Write-side confirmation |
| "Review the design system audit and approve it" | Agentic loop with planner tools | None: no phrase from the list |
| "Why is the frontend team behind?" | Agentic loop with planner tools | None: no phrase from the list |
| "Fire Sarah Chen" | Structured (`fire_employee`) | Destructive confirmation, with a red **Confirm** |
| "Hire a senior backend engineer" | Structured (`hire_employee`) | None |

The two gates are intentionally different. The write-side gate says that the run may write to your org. The destructive gate says that the action destroys or ends something, and its **Confirm** button is red. Neither bypasses the other.

## Reading the Step Log

The palette's step-log mode (introduced in M31) gains three new card kinds for write-side activity. They render with the same `data-step-kind` attribute selector surface as the M31 cards, so the same E2E and tooling patterns apply.

| Step kind | Meaning | Card content |
|-----------|---------|--------------|
| `plan` | The agent's reasoning about the next step | Free-form text |
| `tool_call` | The agent is calling one of the planner tools | Tool name (`decompose_project` / `delegate_subtask` / `review_deliverable`) + arguments JSON |
| `tool_result` | The tool's `{rows, truncated}` envelope or write-result payload | Full envelope, summarized |
| `ticket_created` | A new ticket landed in the DB | Title + assignee handle + plan reference |
| `delegation_made` | An employee was proposed for a subtask, or your approval assigned them | Assignee name + plan reference |
| `review_pending` | A `review_deliverable` call was scored | Outcome + ticket ref + reviewer handle |
| `answer` | The final summary paragraph from the loop | Multi-paragraph markdown |
| `error` | Budget exhausted, timeout, canceled, provider error, or tool error | Reason code + detail |

The palette transitions through the same four states as the M31 read-side loop (**Working**, **Done**, **Failed**, and **Stopped**). Click **Open thread** in any terminal state to jump to the persisted transcript, listed under **Copilot** in Chat.

## The Three Write-Side Tools

| Tool | What it does |
|------|--------------|
| `decompose_project` | Takes a goal or project brief and returns a proposed subtask tree. Each subtask carries the best-scoring assignee. Subject to `planner_max_tickets`, `planner_max_depth` and `planner_approval_level` |
| `delegate_subtask` | Checks that the proposed employee can take the work, or takes the next one from the fallback list, and files a request in the approval inbox with the score behind the choice (`task.delegation_pending`). Approving it creates the ticket, assigns it and starts the employee (`task.delegated`). When nobody is available `planner_escalation_threshold` times for one plan, it records `task.escalated` |
| `review_deliverable` | Records a verdict on a ticket that is `done`: approved, changes requested or rejected, with a short written reason (`review.completed`). A rejection reopens the ticket (`ticket.reopened`): it goes back to Open with the same employee, who starts again when you comment on it. The other two verdicts leave it in Done. Rejections count toward the same escalation threshold |

Every tool returns a JSON-safe envelope. `decompose_project` only proposes: the loop then calls `delegate_subtask` for each subtask, and each call waits for you in the inbox.

## File Deliverables

The planner owns ticket creation, delegation, and review. The employee assigned to the ticket owns the actual deliverable. When that deliverable is a file, the employee can use built-in execution tooling to create:

- `.txt`, `.md`, `.csv`, `.json`, and `.html` files
- `.docx`, `.xlsx`, and `.pptx` Office files
- Modern Office equivalents when the request says `.doc`, `.xls`, or `.ppt`

Generated files are workspace-bounded. If vault storage is available, Team-X also stores the file in the company vault, tags it `agent-created`, and records artifact provenance with the creating employee. Review the file in **Files** or **Autonomy > Artifacts**, then use the ticket discussion or the planner's `review_deliverable` path to accept or reject the work.

## Workload Scoring

`delegate_subtask` picks the best-fit employee using a deterministic four-term function (no LLM call):

```
score(employee, subtask) =
  0.4 * role_fit(employee.role, subtask.type)        // 0-1, capability match with keyword fallback
+ 0.3 * (1 - load_ratio(employee))                   // 0-1, open tickets / max capacity
+ 0.2 * availability(employee)                        // 0 or 1, not in meeting + not archived
+ 0.1 * past_performance(employee, subtask.type)     // 0-1, completion-speed percentile
```

The weights are fixed in `apps/desktop/src/main/services/planner-tools/scoring.ts` and covered by unit tests. Archived, fired, and system employees score zero across the board (so the tool never surfaces them).

**Role-fit** is capability-backed when the employee's official role card and the subtask both expose capabilities. The scorer compares those capability sets and keeps the M32 keyword heuristic (engineer → implement, designer → design, manager → coordinate, etc.) as the fallback for generic subtasks, legacy outputs, and roles without capability metadata. **Past performance** falls back to 0.5 for employees with no completed agentic-runs of the same type, so newly hired employees aren't penalized.

`decompose_project` returns the winner for each subtask as `assigneeId`, with its `assigneeScore`, so the loop sees the assignments before it delegates anything.

## Settings

Four keys live in **Settings → Agents → Task planning**, where they read **Tickets per plan**, **Levels of subtasks**, **Who may plan** and **Failures before escalating**:

| Key | Default | Range | Meaning |
|-----|---------|-------|---------|
| `planner_max_tickets` | 10 | 1-50 | Hard cap on tickets a single `decompose_project` call can propose. Exceeded subtasks are dropped before return |
| `planner_max_depth` | 2 | 1-4 | Max nesting depth of the subtask tree. Depth 1 = flat list, depth 2 = subtasks-of-subtasks, depth 4 = deep hierarchy |
| `planner_approval_level` | `'management'` | `officer` / `senior-management` / `management` / `supervisor` / `lead` | Lowest level that may use `decompose_project`. Anyone below it gets a refusal and no plan |
| `planner_escalation_threshold` | 3 | 1-10 | Failed delegations and rejections on one plan before `task.escalated` is recorded |

All four are clamped server-side on write; the UI surfaces inline validation errors, and the main process re-validates regardless. Changes take effect on the next agentic-loop run; in-flight runs use the snapshot at `start()` time.

### Choosing budgets for your hardware

- **Small org (< 10 employees)**: defaults work. Most decomposition runs propose 3-6 subtasks regardless of cap
- **Mid-sized org (10-50 employees)**: bump `planner_max_tickets` to 20 and `planner_max_depth` to 3 if you regularly decompose multi-team projects. The loop will use more `delegate_subtask` calls before converging
- **Large org (50+ employees)**: workload scoring scales linearly with employee count. The 50-row cap on `query_employees` (M31) means the loop may need multiple `query_employees` calls to find the best assignee; bump `agentic_max_steps` (M31 setting) to 12-16 alongside `planner_max_tickets`
- **Tight quality bar**: set **Who may plan** to Senior Management, so only Officers and Senior Management can decompose a project

## Confirmation Gates

The palette has two confirmation gates. Both render before any write fires.

### Write-side gate

Triggered when the classifier returns `complex_request` and your request has one of these phrases, in capitals or not:

- *decompose* or *delegate*, in any form
- *break down* or *split into*
- *create ticket*, *file ticket*, or *assign ticket*, also as *assign the ticket* and in the plural
- *plan task* or *review deliverable*, also in the plural

The words must stand next to each other: *create a ticket* is not on the list. A task that the Copilot suggested always asks, whatever its words are. The palette shows:

- *Confirm write-side agentic run*, and your request in quotes, cut after 120 characters
- A Cancel button (clears the command, no write fires)
- A Confirm button (dispatches the loop with `confirmed: true`)

There is no way around this question: once it is asked, the run starts only when you press **Confirm**.

### Destructive gate

Triggered for the four destructive structured intents (`fire_employee`, `close_ticket`, `end_meeting`, `promote_employee`). Same shape as the write-side gate, but it reads "Confirm destructive action" and its **Confirm** button is red. The two gates never both fire in the same palette session; the classifier dispatches to one path or the other.

The `task-planner.spec.ts` E2E spec asserts the write-side gate fires AND that the destructive gate is *absent*, guarding against any future mis-routing where a write-side run gets the more aggressive copy.

## Privacy and Runtime

The Task Planner inherits every invariant the rest of the loop honors:

- **Provider router is the only LLM touch-point**: the loop's `decompose_project` calls run on whatever provider the actor (typically the `system-agent`) is configured for. With a model that Ollama runs on this computer, no decomposition data leaves your machine
- **Orchestrator is the only scheduler**: the pause-aware wrapper from M31 still applies. Calling a meeting mid-decomposition pauses the loop's provider calls until the meeting ends
- **Append-only event stream**: every write surfaces six event types (`plan.proposed` / `task.delegation_pending` / `task.delegated` / `task.escalated` / `review.requested` / `review.completed`) on the bus. They show up in the **Audit** tab with planner-aware chips and per-event payload summaries (subtask count, assignee, outcome, escalation reason)
- **Cross-company isolation**: the loop's actor resolution rejects any `employeeId` that does not belong to the requested `companyId`, so a planner run can never write to another workspace
- **Zero phone-home**: same posture as the rest of the app

## Example Run

Input (typed into `Cmd+K`): *"Decompose the frontend redesign into tickets"*

Step by step:

1. **plan**: "I'll break this into five subtasks: design tokens, layout primitives, navigation, content components, and an accessibility audit. I'll propose the tree with `decompose_project`, then delegate each one."
2. **tool_call**: `decompose_project({ brief: 'Redesign the frontend…', projectId: 'proj-1', maxSubtasks: 10 })`
3. **tool_result**: `{ planId: 'plan-1', subtasks: [{ title: 'Design tokens', assigneeId: 'emp-7', assigneeName: 'Mateo Reyes', assigneeScore: 0.84, … }, …], truncated: false }`
4. **tool_call**: `delegate_subtask({ planId: 'plan-1', subtaskTitle: 'Design tokens', assigneeId: 'emp-7' })`
5. **tool_result**: `{ pendingDelegationId: 'pd-1', assigneeName: 'Mateo Reyes', status: 'pending_approval', … }`
6. **(more delegate_subtask + tool_result pairs, one per subtask)**
7. **answer**: "I proposed five subtasks and put each one in your approval inbox: Mateo Reyes for design tokens, Priya Singh for layout primitives, Lin Yu for navigation, Asha Mensah for content components, and Jordan Park for the accessibility audit."

Open **Autonomy > Approvals** to decide. Each approval creates the ticket and starts the employee.

## Troubleshooting

**"The confirmation never appeared; my prompt went straight through."** The question comes only for the phrases listed under [Write-side gate](#write-side-gate). A request that *implies* writes ("clear all the open auth tickets") has none of them, so the run starts at once, with the same tools. It still cannot create a ticket or start an employee by itself: a delegated subtask waits in **Autonomy > Approvals**. It can reopen a finished ticket when it rejects the work. If you want a question before every run, file an issue. The destructive structured intents (`fire`, `close`, `end-meeting`, `promote`) still get the red gate.

**"`decompose_project` proposed only 3 subtasks even though I asked for 10."** The `planner_max_tickets` setting is a *cap*, not a target. The LLM proposes whatever subtask count it judges appropriate; the cap only kicks in if it tries to exceed the limit. If you want larger decompositions, give the prompt more concrete scope ("decompose into 8-10 leaf subtasks" or "produce a depth-3 plan with subtasks of subtasks").

**"`delegate_subtask` keeps assigning everything to the same employee."** Workload scoring weighs role-fit at 40% and availability at 20%, so an employee whose title matches the subtask type AND who is not in a meeting will dominate small orgs. Bump the load weight by lowering role-fit influence; currently the weights are locked at 0.4/0.3/0.2/0.1 and require a code change. As a quick fix, mark the over-assigned employee as in a meeting (or temporarily archive them) so `availability(employee)` returns 0 and the next-highest-scoring employee wins the round.

**"All employees scored 0 in the workload-scoring trace."** Three reasons: every employee is `archived` or `fired` (check the org chart), every employee is `is_system = 1` (only the system-agent exists in this company: hire someone), or the role-fit branch returned 0 across the board because the required capabilities did not match any role and the fallback keyword scorer found no title/type match. Check the `task.delegated { score: 0 }` payload in the Audit tab for the offending subtask.

**"My `decompose_project` returned a `truncated: true` envelope."** The plan exceeded `planner_max_tickets`. Trailing subtasks were dropped before return. Either bump the setting or rephrase the prompt to ask for fewer leaves up front; the loop almost never re-queries with a higher cap on its own.

**"A subtask escalated and I don't know why."** On one plan, `planner_escalation_threshold` delegations found nobody available, or that many reviews rejected the work. The `task.escalated` payload has the plan and the reason. Filter the Audit tab on `task.escalated` and expand the row.

**"The run reached its limit in the middle of a decomposition."** The M31 step / token / wall-clock budgets apply to the planner runs too. Decomposition runs that fan out into many `delegate_subtask` calls burn the step budget faster than read-only Q&A runs. Raise **Steps per run** to 16 and **Tokens per run** to 16000 in Settings → Agents → Run limits for large decompositions.

**"The write-side gate shows but Confirm dispatches a destructive run anyway."** The gate's `gateKind` field is part of the `needs_confirmation` response shape. If the palette ever showed the write-side gate but submitted a destructive intent, that's a `command-service.ts` regression; file it. The `task-planner.spec.ts` E2E spec asserts the gate kind explicitly to guard against this.

**"The Copilot thread shows the planner run, but my dashboard kanban hasn't updated."** Known regression class: IPC channels that mutate state must emit a bus event (architectural invariant #11). The `task.delegated` event triggers ticket-list invalidation in `use-ticket-list.ts`. If the kanban is stale, the bus event likely didn't fire (check the Audit tab: if the event row exists, the renderer-side cache is the bug; if not, the tool implementation didn't emit). Refresh the dashboard or switch tabs and back as a workaround.

**"How do I stop a planner run mid-decomposition?"** Same as M31: click **Stop** in the palette, or in the Copilot's conversation in Chat, while the run is going. The `command.stop` IPC channel fires the `AbortController`. Requests already in the approval inbox stay there for you to approve or reject, and nothing new is added. The terminal step is `error { reason: 'canceled' }` and `agentic.failed { reason: 'canceled' }` fires on the bus.

**"Can I write my own planner tool?"** Not yet. The three tools are built in on purpose, not loaded from a plugin, so they bypass the MCP host and can't accidentally spawn external write paths. Custom planner tools are not part of the Phase 6 surface.

## Privacy

Everything the planner touches is already in your Team-X database. The three planner tools read employees, tickets, projects, and runs metadata from local repos and write tickets back to the same database, none of which leaves your machine except via LLM provider calls, which are bounded by your privacy tier.

If your max privacy tier is `local`, the entire planner uses only providers in the Local tier. With a model that Ollama runs on this computer, nothing leaves it. A model that runs on Ollama's servers is refused; that is [new after v3.6.0](./configuring-providers.md#ollamas-cloud-models). If you allow `proprietary-cloud`, the loop may route `decompose_project`'s prompt-and-response through Anthropic / OpenAI / Google depending on your configured providers, in which case the project description, employee names, and final ticket titles transit those APIs. The provider-router enforces the privacy filter at call time.

The audit log persists every plan, every delegation, and every review. If you need to purge a sensitive run, delete the thread row; the `events` table is append-only, but the thread-level surface is editable. True forensic purging of the underlying audit events requires a database-level operation outside the UI.
