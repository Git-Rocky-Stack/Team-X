# Engineering review of Team-X PR #49

**Recommendation — Request changes before merging.** Two restore failures can silently discard local work. They are the highest priority even with a green build. Address the scheduling and accounting findings before shipping 3.6.0.

Reviewed on 2026-12-23. [PR #49](https://github.com/Git-Rocky-Stack/Team-X/pull/49) covers 43 commits and 1,238 files, with 73,091 additions and 97,034 deletions. GitHub's base and head matched the local comparison.

| Revision | Commit |
| --- | --- |
| `main` | `8063798fef6934edaac600869f77b702f004f980` |
| `design/console-fidelity` | `2936b4b0851cceb86b3d12b4108391491b919f22` |

| Priority | Count | Findings |
| --- | ---: | --- |
| P1 · merge blockers | 2 | 01–02 · Loss of live data during restore or on a later start |
| P2 · functional defects | 14 | 03–16 · Scheduling, recovery, budgets, cost reporting, ownership, settings, vaults, model capacity and dashboard counts |
| P3 · reliability and maintenance | 4 | 17–20 · Live history, process shutdown, startup cost and guidance |

**How to read the evidence.** Paths beginning with `main/` and `renderer/` are relative to `apps/desktop/src/`. Other paths start at the repository root. Lines refer to the head above. “Reproduced” means an isolated test asserted the observed behavior. “Traced” means the conclusion follows from the code path. The report includes existing gaps in touched workflows and identifies those separately where the underlying behavior predates this change.

## P1 · Restore safety

### 01 · A partial backup can replace a complete live vault

**Reproduced with SQLite and real temporary files.** `main/services/backup.ts:162–171` accepts a parsed manifest and a SQLite header. `main/services/backup-restore.ts:89–99,173–191` runs `db.pragma('quick_check', { simple: true })` and copies whatever files remain. It never compares the staged vault with the manifest or the database's file records.

I created a two-file backup, added a newer live row, removed one file from the backup copy, and restored it. `applyPendingRestore` returned true. The newer row was replaced as expected, but the intact live copy of the missing file was also gone. This contradicts the damage guarantee in `docs/user-guide/backup-and-restore.md:35`. An incomplete transfer between machines is enough to trigger it.

**Fix and test.** Validate the backup version, expected schema, file inventory and sizes before the first rename. Where available, compare file hashes with the staged database. Validate the same invariant when publishing a backup because `backup.ts:125–149` snapshots SQLite before copying mutable files. Test a missing file, a missing directory, a truncated file and deletion during backup. Every failed restore must preserve both live stores.

### 02 · Failure to remove the restore request permits a second destructive restore

**Reproduced using a simulated file lock.** `main/services/backup-restore.ts:164–167,190–199` calls `await closeRequest()` after `swapAll`. If `fs.rm(requestPath, { force: true })` fails, the request and previous files survive. `main/boot/pending-restore.ts:29–39` only blocks startup for `UnfinishedRestoreError` and tells the user the original workspaces are unchanged for other errors.

I failed just the request removal after the swap. The ordinary error left the restored database in place. I inserted a row to simulate work after startup, released the lock and started recovery again. `undoInterrupted` at lines 132–141 rolled back the database and the backup was applied again. The new row disappeared. The test exercised the file operations and simulated the continuation allowed by the boot handler.

**Fix and test.** Keep startup blocked while any surviving request could undo the installed database. Persist an unambiguous committed state before permitting writes. A committed request should only retry cleanup. Exercise each boundary between the final rename, commit, request removal and cleanup, including a second restart after writing new data.

## P2 · Work scheduling and recovery

### 03 · Archived workspaces can still start scheduled model calls

**Reproduced in two tests.** `main/db/repos/agent-wakeup-requests.ts:309–324` selects due companies from wakeups alone. `main/orchestrator/heartbeat-service.ts:219–247,353–375` calls `startScheduledWork(request)` for due schedules. `main/boot/scheduled-work.ts:23–44` checks the item and assignee. `main/orchestrator/run-turn.ts:159–162` checks only `if (!company)`. Archive retains the company row.

A due entry in an archived workspace reached the enqueue spy. Separately, the real orchestrator invoked a fake provider for an archived workspace. The workspace is hidden while work can still consume resources. Routine scheduling already excludes archived companies in `main/services/routine-service.ts:328`.

**Fix and test.** Exclude archived workspaces from due work and recheck status at dispatch to cover an archive during a wait. Define whether overdue entries resume or expire on restore. Test archive before the timer fires and after enqueue, then restore.

### 04 · Restart recovery can change the assignee or drop a reassignment

**Reproduced in two tests.** `main/boot/scheduled-work.ts:28–44,52–58` writes a human message to a linked ticket and queues the schedule's employee. `main/boot/unanswered-work.ts:25–31,46–65` reconstructs the recipient from `ticket.assigneeId` and guesses whether work was requested from the latest message. The schedule owner and ticket owner are independent.

I scheduled Iris on Omar's ticket and simulated restart before a reply. The same message ID was queued for Iris before restart and Omar after it. A second test reassigned a ticket to someone who had replied earlier. The new notice uses `authorKind: 'system'` in `main/ipc/handlers/tickets.ts:289–316`, and the `!hasStarted` check discarded the queued request.

**Fix and test.** Persist the requested employee, source, message ID and delivery state with the work request. Recover pending requests by identity. Exercise different owners, returning owners, a cancelled request, and a second boot. Require exactly one delivery to the intended employee.

## P2 · Budgets and accounting

### 05 · An old approval can strand a workspace in the next month

**Reproduced.** `main/services/budget-admission.ts:109–119` filters decisions with `row.createdAt >= startAt`. Its pending lookup at lines 142–154 uses `findPendingApprovalItem` without a date window. `main/db/repos/budgets.ts:389–410,451–455` can reuse the old row without changing its creation date.

With a $5 cap and approval above $2, I left a $6 April request pending, advanced to May and spent $6 again. Only April's request was offered. Approving it left the workspace paused with zero pending approvals.

**Fix and test.** Scope requests and decisions to the same budget period. Expire or supersede prior pending items and create a fresh one. Approving May's request once must release May's hold while preserving April's history.

### 06 · Lowering a cap can pause work without creating the required approval

**Reproduced.** `main/services/budget-governance-service.ts:243–249,403–440` calls `followPolicyChange` after saving. `main/services/budget-admission.ts:211–238` pauses at the cap but does not request approval. Ordinary queued work hits `if (pauseReason) continue` in `main/orchestrator/index.ts:327–351` before admission can create one.

I approved $6 spend under a $10 cap with a $2 approval line, then lowered the cap to $5. The previous below-cap decision correctly did not authorize exceeding the new cap. The workspace paused with no item to approve.

**Fix and test.** Reconcile the pause and approval together after policy edits and on startup. For an approval-enabled policy, ensure one actionable request exists for the current cap unless a valid decision already exists. Keep the no-approval hard stop distinct.

### 07 · A partial OpenRouter charge becomes the known total

**Reproduced with mocked provider traffic.** `packages/provider-router/src/sdk-stream.ts:157–170` adds only defined charges and sets `event.usage.costUsd = charged` when any charge exists. `main/boot/cost.ts:35–40` immediately returns that amount. `main/orchestrator/turn-bill.ts:40–43` labels it known.

A two-request tool turn reported $0.012 on the first request and token counts without a price on the second. Both requests were present, but the total was exactly $0.012. The unpriced request never reached model-based pricing.

**Fix and test.** Preserve charge presence per request. Sum reported charges and price only missing ones, propagating partial or unknown status when necessary. Cover both orders, an explicit zero and no charges at all.

### 08 · Interrupted helper calls and minutes can be recorded as free

**Reproduced for helper calls, traced for minutes.** `main/services/governed-completion.ts:74–110` and `main/orchestrator/meeting-minutes.ts:199–246` initialize `usage` with zero counts, replace it only on `done` and call `billReportedUsage` even after a partial reply fails. `main/db/repos/runs.ts:151–165` classifies failed zero-token rows as known. `main/services/budget-governance-service.ts:298–301` skips those rows.

A fake provider returned text and then threw. With a token-dependent calculator the helper recorded zero input, output and cost. The existing test at `main/services/governed-completion.test.ts:40,100–113` uses a constant price and checks that spend posting was called, which misses the outcome.

**Fix and test.** Share the normal turn's interrupted-call calculation at `main/orchestrator/run-agent.ts:540–548`. Distinguish missing usage from explicit zero. Test ledger amounts and cost status after a partial response, a pre-response failure and a free local call.

### 09 · Planner model calls are missing from the ledger

**Traced, existing gap.** `main/boot/agentic-loop.ts:304–338` starts a separate stream for decomposition and review summaries, explicitly discards the usage and returns `{ text }`. The outer stream at lines 404–457 only receives its own usage. The new rejection workflow at `main/services/planner-tools/review-deliverable.ts:101–120` performs this additional call before reopening a ticket.

**Fix and test.** Route nested calls through an accounting service or aggregate their usage exactly once into the parent. Include admission and the actual resolved model. Use distinct charges on the parent and the review summary and assert their sum in telemetry and budget spend.

## P2 · Ownership and settings

### 10 · Reopening a ticket and ending a meeting can give work to former employees

**Reproduced in two tests.** `main/db/repos/employees.ts:268–285` deliberately retains the owner of a finished ticket. `main/db/repos/tickets.ts:210–215` reopens it with `status: 'open', closedAt: null`, leaving the same owner even after firing. Review rejection calls this method at `main/services/planner-tools/review-deliverable.ts:117–120`. Dispatch excludes former employees via `main/services/staff.ts:4–14`.

Separately, I removed an attendee after a meeting round. The fake chair returned that attendee as the action owner. `main/orchestrator/meeting-service.ts:162–168,379–391` resolved historical employee rows and created a new ticket with the former attendee's ID. The rounds themselves already use `findStaff`.

**Fix and test.** Keep names for history, validate current employment whenever work becomes actionable, and leave the ticket unassigned with a visible reason if necessary. Test review rejection, board reopening and removal during minutes generation.

### 11 · Reassignment preserves a stale closure date

**Reproduced.** The drawer at `renderer/src/features/tickets/ticket-detail.tsx:83,149–169` permits assignment while Done. `main/db/repos/tickets.ts:166–171` sets `status: 'in-progress'` without clearing `closedAt`. The new update logic at lines 150–154 uses `coalesce`, preserving that first timestamp even when the ticket is closed again.

I closed a ticket, advanced the clock, reassigned it and closed it through `update`. It carried the old close time both during work and after the second closure. The assignment path at `main/ipc/handlers/tickets.ts:224–243,325–332` also emits only the assignment event.

**Fix and test.** Centralize status changes and emit the same reopen event from all entry points. Assert a null close time while active, a new time on the next close and a stable time on a repeated Done update.

### 12 · A failed preset change leaves a partially applied permission policy

**Reproduced in the renderer.** `renderer/src/features/settings/permissions-section.tsx:79–101` runs `await deleteGrant.mutateAsync(grantId)` for each removal, then creates grants one at a time. The change spans independent IPC calls. A failed write has no rollback.

Starting with Advanced, I selected Safe and failed the first create after the removal. The mocked authority store ended with no grants. The previous policy was lost and the selected policy was incomplete. An empty grant list also has its own role-dependent semantics in `main/services/authority-resolver-service.ts:222–239,303–315`.

**Fix and test.** Apply the complete change in one main-process transaction, preserving unrelated grants. Invalidate queries once after commit. Inject a failure at each write and require either the complete old policy or the complete new policy.

### 13 · A folder selected for one workspace can be granted to another

**Reproduced in the renderer with a mocked IPC bridge.** `renderer/src/App.tsx:74–75,189–191` keeps Settings mounted across workspace changes. `renderer/src/features/settings/permissions-section.tsx:63–67,218–240` preserves `useState('')` for the path while submitting the current `companyId`.

I entered a folder in workspace A, switched to B and pressed Allow. The form retained A's path and submitted it with B's ID. A user action is still required. The form silently changes the recipient of that action.

**Fix and test.** Key workspace-specific settings by company ID. Clear drafts on a switch and ignore stale picker results. Verify that switching before submission or during a picker cannot reuse the previous selection.

## P2 · Storage, capacity and reporting

### 14 · Restoring an empty vault leaves newer files on disk

**Reproduced.** `main/services/backup.ts:60–75` creates the destination directory only while copying a file. `main/services/backup-restore.ts:173–177` builds swaps only for `slugs` found in the backup directory. An empty vault has no entry there.

I backed up an empty vault, created `later.md` and restored the snapshot. The restore succeeded and the file remained. It can be copied into later backups because backup creation walks folders on disk. The guide promises replacement of every vault file at `docs/user-guide/backup-and-restore.md:29`.

**Fix and test.** Record explicit inventory for empty vaults and plan the replacement against live and backed-up workspaces. Require a validated inventory before clearing anything. Test empty vaults, workspaces created after the backup, legacy backups and rollback.

### 15 · A model loading during a capacity change can exceed the new limit

**Reproduced with fake server handles, an existing race in the refactored pool.** `packages/local-gguf-runtime/src/pool/lru-pool.ts:80–89,114–125,147–150` calls `await ensureCapacity()` before loading, while `setMaxConcurrent` independently evicts committed entries. A load can commit after the limit changes.

With A loaded and a limit of two, I held B's load open, lowered the limit to one and completed B. The pool reported two loaded models with a maximum of one. Both can continue consuming memory.

**Fix and test.** Serialize resizing with load and commit, or recheck capacity before publishing the handle. Verify the surplus handle stops exactly once, including when shutdown overlaps the resize.

### 16 · Mission Control can say “Nothing is stuck” with blocked tickets

**Reproduced in the projection.** `renderer/src/features/dashboard/dashboard-queue-projections.ts:56–89,106–116` skips `if (!ticket.assigneeId) continue` and totals only roster rows. `renderer/src/features/dashboard/mission-control-dashboard.tsx:98–103,166–177` uses those totals for workspace-wide Open work and Blocked.

A single unassigned blocked ticket produced zero for both totals. Firing an owner can put a real ticket into this state. The Tickets view still shows it.

**Fix and test.** Count workspace totals directly from tickets. Keep employee queues for the per-person breakdown. Assert agreement with Tickets for unassigned, former-owner and active-owner cases.

## P3 · Reliability, performance and documentation

### 17 · The live-run counter inherits a six-card display limit

**Reproduced in the projection.** `renderer/src/features/dashboard/agent-runs-projections.ts:38,53–54,121–138` uses `.slice(0, MAX_RUNS)` after merging history and live events. `renderer/src/features/dashboard/use-dashboard-agent-runs.ts:26–34` also requests six rows. The counter at `renderer/src/features/dashboard/mission-control-dashboard.tsx:100–101` counts running entries in that truncated list.

One long-running entry disappeared after six newer completions. No end event occurred for it. Keep an active-ID set or query active runs independently. Limit only the visible history cards and test a long run alongside six short ones.

### 18 · Stop reports completion before Windows confirms process termination

**Traced.** `main/orchestrator/execution/command-runner.ts:66–80` calls `killProcessTree(child)` and immediately resolves the command. `main/services/kill-process-tree.ts:15–24` starts asynchronous `execFile` on Windows, with a fallback only in its callback. Cleanup can still be pending when the caller considers the command finished.

Return a bounded completion promise, distinguish exit from a termination request, and surface failure if cleanup cannot be confirmed. Test delayed completion and failed termination with a fake child. Verify the Windows behavior with a harmless child process in CI.

### 19 · Startup reads full conversation histories to recover a small queue

**Traced, impact unmeasured.** `main/boot/unanswered-work.ts:51–60` loops over every live workspace and thread, reading `messagesRepo.listByThread(threadId)` synchronously. `main/db/repos/messages.ts:86–92` selects every column and row. Ticket lookup at `main/db/repos/tickets.ts:115–117` also runs once per ticket thread. Migration `main/db/migrations/0039_list_indexes.sql:9–17` improves lookup but does not reduce the message content materialized.

Use the persisted queue proposed in 04. As an interim fix, batch latest-message and prior-author checks in SQL. Benchmark startup with thousands of answered threads and only a few pending requests. Track rows read and time on the Electron main thread.

### 20 · The archive guide contradicts the new Restore action

**Traced.** `docs/user-guide/scenarios/06-multi-workspace-operations.md:193–197` says “the app has no way to restore an archived workspace.” `docs/user-guide/video-scripts/README.md:293` repeats the claim. `renderer/src/features/settings/archived-workspaces-section.tsx:10–18,37–45` implements Restore, and `docs/user-guide/whats-new.md:50` describes it.

Update both instructions to point to Settings → Data → Archived workspaces. Distinguish archive, permanent deletion and whole-app backup restore. Add the scenario to the documentation walkthrough. The link checker cannot catch this contradiction.

## Engineering assessment and verification

The shared SDK adapter, separation of the restore boot phase, real SQLite tests and centralized permission evaluation give the team useful places to fix these defects. The recurring problem is that related operations still decide the same rule independently. The highest-value cleanup is to give each rule one owner.

1. **Restore lifecycle.** Validate the staged snapshot, make commit durable and separate post-commit cleanup from rollback. Require both P1 failure cases to pass before merging.
2. **Work lifecycle.** Store durable requests with recipient and state. Recheck the workspace and employee when starting work. Keep audit events and ticket timestamps in the same transition.
3. **Accounting.** Use one per-request accounting routine for normal turns, tool calls, helpers and minutes. Assert final ledger values and budget decisions in tests.
4. **Renderer state.** Scope drafts to their workspace. Base aggregate counts on the complete underlying data and limit presentation separately.

### Evidence collected

| Check | Result |
| --- | --- |
| GitHub PR metadata and checks | All nine reported checks passed, including Windows, macOS and Ubuntu jobs, Electron smoke, CodeQL, policy and claims checks |
| Local environment | Windows, Node 26.15.0, pnpm 9.15.9, existing installed dependencies |
| `pnpm test --reporter=dot` | 451 files passed, 2 skipped. 5,626 tests passed, 5 skipped |
| `pnpm typecheck`, `pnpm lint`, `pnpm lint:eslint` | Passed. Biome checked 1,286 files |
| `pnpm audit:claims:strict`, `pnpm audit:links`, `pnpm audit:filesize` | Passed. 228 claims verified, 65 documents checked, 727 production files checked with 5 capped exceptions |
| `pnpm sign:pack:verify` and `git diff --check origin/main...HEAD` | Passed |
| Additional local tests | 19 observations reproduced in three batches of 6, 8 and 5. Fixtures used temporary files, SQLite, controlled clocks, fake model handles, mocked traffic and renderer tests. Assertions described the defective outcomes. Temporary tests were removed after the review |

**Scope and limits.** This was a risk-based review of the PR diff and related callers. It sampled the large renderer rewrite and documentation changes. It did not cover every changed line. The local sandbox blocked subprocesses for some checks. Those checks passed when rerun with the needed worker access. Electron smoke and other operating systems were verified through GitHub's reported results. No live cloud requests, GPU loads, physical power interruptions, packaged release builds, independent penetration testing or hands-on visual and assistive-technology walkthroughs were performed. The P1 tests used temporary data only. No application code was changed.
