# Team-X PR #49 · Fourth engineering review

**Request changes.** I reproduced two ways a legacy restore can discard data. I would block the merge on both. I also found 13 P2 issues and two P3 display issues. The latest commit changes only a test timeout. Its CI run was still in progress at review time.

Reviewed December 24, 2026. [PR #49](https://github.com/Git-Rocky-Stack/Team-X/pull/49) was open. The Windows checkout matched the published PR. The head advanced during the audit, and I reviewed the additional commit.

| Scope | Revision |
| --- | --- |
| Base | `main` at `8063798fef6934edaac600869f77b702f004f980` |
| Head | `design/console-fidelity` at `a4ebd5fce2861299e45541c2954bd8d70904fe88` |
| Full comparison | 65 commits, 1,280 files, 83,494 additions and 97,803 deletions |
| Focus | The 134 files changed since `c2b415e`, the [third review](PR-49-THIRD-REVIEW.md) regressions and adjacent production paths |

This was a risk-based review. I ran the full suite and traced selected paths through the application. The findings describe behavior at the reviewed head. Some of the underlying code predates this PR. Paths starting with `main/` and `renderer/` are relative to `apps/desktop/src/`.

## P1 · Legacy restores

### F01 · A partial version 1 backup can erase the only edited copy

**Reproduced with native SQLite and Windows files.** The backup database listed `plan.md` with its original upload hash. Its manifest and folder agreed on zero files. I put an edited copy at that exact live path and applied the restore. It returned true, the database still listed the file and the file was gone.

This is a plausible output of the old writer. On `main`, `services/backup.ts:184–210` catches a vault copy error and counts only successful copies. In the new reader, `main/services/backup-contents.ts:247–262` checks those totals. `main/services/backup-restore.ts:255–276` treats matching totals as evidence that an unaccounted database file was already absent. It skips the live file if its bytes differ from the original upload, then replaces the vault.

**Fix and regression.** Treat an unexplained version 1 database reference as an incomplete backup when no verified copy can be staged. Refuse before swapping and identify the file. Test an edited live copy, a missing copy, a recoverable exact copy and a genuinely empty vault with no references.

### F02 · A version 1 file can change after restore selection

I uploaded `hello`, edited it to `edited version A` and selected a legacy backup of that edit. I replaced only its file with `edited version B` before applying the request. Restore succeeded, installed B over A and replaced the live database. **The version 2 control rejected the change and preserved both live stores.**

`main/services/backup-contents.ts:264–279` includes the database and log contents in the legacy identity, but only paths and sizes for vault files. `main/services/backup-restore.ts:181–193,213–217,232` skips comparison to the upload hash for an edit that changed the original length. An equal-length substitution after selection then passes.

**Fix and regression.** Capture hashes of the actual legacy files at selection and verify the staged files against them before swapping. Include the case above. Keep the separate check for pre-existing corruption. A legacy manifest alone cannot distinguish a legitimate same-size edit from damage that predates selection.

## P2 · Scheduling, ticket ownership and delivery

### F03 · The heartbeat can lose or duplicate one scheduled occurrence

I failed only the database update that marks the wakeup completed. The first reply finished. After advancing the retry deadline and processing the next two ticks, I observed a second provider call with the identical instruction. In a second probe I retained the state immediately after the processing mark, before handoff. After recovery, the row remained `processing` with no due company, queued request or call.

`main/orchestrator/heartbeat-service.ts:216–259` marks processing, hands off, then records success. `main/boot/scheduled-work.ts:34–63` commits a fresh message ID on every attempt. `main/db/repos/agent-wakeup-requests.ts:323–339` only selects pending and retryable failed rows. Commit the occurrence, message, request and wakeup outcome together or persist an idempotent receipt keyed by wakeup ID. Recover interrupted claims and test both failure points, including a retry after the first run has ended.

### F04 · Editing a waiting schedule still sends the old instruction

With dispatch paused, I let the heartbeat hand off “Send to printer”, saved “Do not print” and restarted. The database showed the correction. The only model call still requested printing.

`main/ipc/handlers/schedule.ts:46–51,227–233` preserves a handed-off request on a notes edit. `main/orchestrator/turn-relevance.ts:30–38` checks time, status and employee only. Refresh the pending message and any changed ticket link, or invalidate and prepare it again. Assert exactly one call with the saved text and no repetition after a run has started.

### F05 · Removing a participant after handoff drops their scheduled work

I queued a due schedule entry on a ticket, removed its employee from the ticket while dispatch waited and restarted. The schedule still said scheduled, its wakeup said completed and the queue was empty. No DM or model call followed.

`main/ipc/handlers/tickets.ts:400–403` and `main/orchestrator/index.ts:730–736` cancel all work for that employee in the thread. The DM fallback in `main/boot/scheduled-work.ts:71–78` only runs at initial handoff. Move still-valid schedule work to a DM when removing membership. Test removal on either side of the heartbeat, preserving one occurrence and no ticket membership.

### F06 · The DM fallback loses the routine budget

With $6 spent against a $5 routine cap, admission by ticket ID refused the work. I scheduled that ticket for a removed participant. The DM ran, company spend rose to $7 and routine spend stayed at $6.

`main/boot/scheduled-work.ts:31–52,71–73` loses the ticket association on the DM path. `main/services/budget-governance-service.ts:233–237,318–332` derives the routine from the conversation. Retain the paying ticket or routine on the individual request and run. Verify the cap before and after recovery, and keep unrelated DMs outside this budget.

### F07 · Reassignment leaves the first assignment executable

I paused dispatch, created a ticket for Omar, reassigned it to Iris and recovered the queue. Omar received the original ticket as his final instruction, then Iris received the reassignment. The first call was a work request, even though the ticket already named Iris.

`main/ipc/handlers/tickets.ts:143–169,238–311` creates both requests. `main/orchestrator/turn-relevance.ts:26–48` cannot distinguish assignment work from a participant's question. Tag assignment turns with the ticket and assignment revision. Supersede obsolete assignments while keeping participant comments and any intended notification.

### F08 · Ticket comments can be acknowledged without any durable reply request

I failed inserts into `turn_requests` for an assigned ticket. The comment handler returned a message ID. The comment persisted, a work failure was reported, and recovery found no request. Direct chat correctly rolls back in this scenario.

`main/ipc/handlers/tickets.ts:471–509` saves the comment before `main/ipc/handlers/context.ts:230–250` starts each reply independently. Save the comment and intended requests together, then dispatch after commit. Test a failure on the second of two recipients so a retry cannot double-send to the first.

## P2 · Admission and accounting

### F09 · The command and Copilot loop can start after archive or a hard cap

I held provider resolution with zero model calls. In one run I archived the workspace and dropped queued turns. In another I posted $6 to a $5 cap with auto-pause off and confirmed fresh admission refused. Releasing resolution led to one successful model call in each case. I also reproduced stale admission across a pause.

`main/services/agentic-loop-service.ts:258–269,322–333,371–376` checks the budget before resolution. The later gate sees only pause reasons via `main/boot/agentic-loop.ts:168`. Recheck current workspace status and budget after resolution and after any pause, before calling the provider. Test both routes separately from the regular chat orchestrator.

### F10 · An agentic run can begin after shutdown has finished waiting

I held `resolveComplete`, awaited `stopAll()`, then released the resolver. A new run opened and completed. In the app, shutdown can already be closing the database and providers at that point.

`main/services/agentic-loop-service.ts:218–219,322–327,501–519` tests the closing flag on entry and registers the run after the wait. Track starting work, cancel it during shutdown and recheck before opening a run. Assert no late model call or database write.

### F11 · Switching runtime profiles can charge B for a call through A

I resolved provider A, held prompt preparation, exhausted A's $5 cap and confirmed a fresh refusal. I changed the employee's binding to B and released preparation. The run used provider A. Its $1 ledger entry was attributed to B.

`main/orchestrator/index.ts:494` selects the provider early. `main/services/budget-governance-service.ts:246–247,318–329` looks up the current binding independently for admission and accounting. Capture the resolved profile with the provider and run. Rebuild preparation on a binding change or apply the original profile's cap consistently. Test rebinding both before start and during streaming.

### F12 · A failed ledger write leaves an employee cap behind actual spend

I set a $1 employee cap and failed only the employee ledger insert on a $1 run. Company spend reached $1. After clearing the fault a second $1 call succeeded. The company showed $2 and the employee showed $1.

`main/services/budget-governance-service.ts:342–366` writes scopes one by one. `main/orchestrator/run-agent.ts:561–564` logs posting failures. Boot retries interrupted runs at `main/boot/governance-services.ts:193–197`, leaving a finished run outside that path. Persist the accounting obligation with run completion, post all scopes atomically and reconcile before further admission. Test recovery and idempotent replay.

## P2 · Scans and conversation history

### F13 · Scan for Work sends superseded requirements

I queued a scan for an open, unassigned ticket asking to “Send to print now”. I saved “Do not print” while dispatch was paused, then released it. At the mocked HTTP boundary the final user instruction still said to print. I saw this with raw history, packed history and a one-turn limit. A newer ticket context block can now contradict the instruction.

`main/orchestrator/proactive-dispatch.ts:414–450` embeds a snapshot in the trigger message. `main/orchestrator/turn-relevance.ts:39–44` checks status, ownership and removal. Check the ticket revision as well. Rebuild the task when requirements change and verify the final HTTP instruction after live dispatch and recovery.

### F14 · Disabling proactive work allows fresh dispatches from an existing scan

I switched the workspace off during the first of two replies and confirmed `isEnabled` returned false. The second ticket still started, giving a count of two. In a separate test I switched it off after queueing the first ticket but before dispatch. It also ran.

`main/services/proactive-trigger-service.ts:492–503,523,588` checks the switch once. Neither dispatch nor turn relevance checks it again. Recheck both switches before each handoff and at start, including recovered scans. Leave the first running reply alone and verify the count excludes work that never started.

### F15 · A stopped instruction goes out with the next unrelated message

I paused dispatch, queued “Please send the attached report to the team”, stopped it successfully, then asked “What time is it?” The next HTTP request contained two consecutive user instructions with no indication the first had been cancelled. Both raw and packed histories did this. The one-turn limit excluded the older text. I verified the outbound instructions only. No report was sent.

`main/orchestrator/index.ts:146–155,357–386` stops the request and leaves an empty reply. `main/orchestrator/turn-context.ts:47–61` and `main/services/context-blocks.ts:34–40` filter the empty reply and retain the request. Persist cancellation on the request message or a linked disposition. Keep it visible in chat and exclude it from actionable history and derived objectives.

## P3 · Chat display

### F16 · Completing a schedule can leave a phantom Stop button

With a scheduled DM waiting, I cleared the queue and delivered the cancellation note's `message.persisted` event followed by `schedule.completed` in jsdom. The open drawer made no pending-state query and continued showing the old pause reason and Stop.

`main/orchestrator/index.ts:404–430` emits the note. `renderer/src/lib/event-refresh.ts:83,150–153` omits the waiting query for these events. Refresh `chat-waiting` for that thread on queue changes. Test cancellation, completion, deletion and rescheduling with the drawer open.

### F17 · The first token after reload hides the saved part of a reply

I reopened a running thread with a persisted partial response and delivered a new delta for the same message ID. Only the suffix remained visible. Stop still worked in the previous regression test. This is a temporary display problem.

`renderer/src/store/turns.ts:89–96` starts the stream from empty text after a reload. `renderer/src/features/chat/thread-messages.tsx:23–26,57–65` removes the saved row as soon as a delta identifies it. Hydrate the live text and a sequence position, or send cumulative snapshots. Test reload between two chunks and check that neither text disappears nor text repeats.

## Third-review disposition

The checked-in regression cases for the previous examples passed locally. The related findings above exercise different inputs, timings or entry points.

| Previous IDs | Current evidence | Remaining exposure |
| --- | --- | --- |
| T01–T03 | Case aliases preserve edits, repeat uploads preserve prior files, and replacement of the selected database or log is refused. | F01–F02 concern version 1 files. |
| T04–T05 | Ordinary chat checks admission after preparation. Direct ticket and linked proactive threads observe the routine cap. | F06 and F09–F12 cover other payers, execution paths and persistence. |
| T06–T07 | Stopping or archiving a preparing chat removes its row. Direct send and run creation roll back on the tested queue failures. | F03, F08, F10 and F15 |
| T08–T09 | Scans include the title and requirements and skip closed or taken tickets. | F13–F14 |
| T10–T11 | Cancellation stops scheduled requests and removing a participant cancels their pending ticket replies. | F03–F07 and F16 |
| T12–T13 | The current message is reserved whole or refused. Superseded rejections no longer increment the failure tracker. | F04 and F13 concern which text was selected. |
| T14–T15 | Fake-process tests cover failed stops during resize and immediate exit following readiness. | No repeat observed. |
| T16 | The reloaded drawer offers Stop before another token. | F17 concerns the displayed stream. |

## Verification and CI

The [earlier CI run](https://github.com/Git-Rocky-Stack/Team-X/actions/runs/51709581525) at `6eaa5f3` timed out after 5,000 ms in `packages/intelligence/src/public-api.test.ts:40–41` during Ubuntu coverage. The log showed no snapshot mismatch. Windows and macOS passed. Electron smoke was skipped.

The [new head](https://github.com/Git-Rocky-Stack/Team-X/pull/49/checks) raises the limit for that one TypeScript compiler test to 30 seconds. The application code is identical. Policy and claim checks passed. The three operating system jobs were in progress at the last check.

| Local check | Result |
| --- | --- |
| Windows, Node 26.15.0, pnpm 9.15.9 | Existing dependencies. CI uses the repository's Node 22.22.2 pin. |
| `pnpm test` and `pnpm test:coverage` | Both passed at `6eaa5f3`. I repeated the full coverage run at `a4ebd5f`. All three runs had 6,002 passing tests and six skipped across 467 passing files and two skipped files. |
| V8 coverage at `a4ebd5f` | 80.84% lines, 79.54% statements, 75.91% functions, 72.90% branches. Configured thresholds passed. |
| Typecheck, Biome, ESLint, Git whitespace | Passed. Biome checked 1,312 files. |
| Strict claims, docs, source size, role pack | 229 claims verified, 65 documents checked, 737 production files with five capped exceptions, signature valid. |
| Additional audit probes at `6eaa5f3` | 33 passing observations across seven temporary test files, including controls and existing fixture cases. These asserted observed behavior, including the defects above. All seven files were removed. |

I used native SQLite and temporary Windows files for restore, migrated sql.js repositories for orchestration, controlled waits, write failures, mocked providers and HTTP, and jsdom. Legacy fixtures used the version 1 manifest shape. Recovery tests exercised startup functions against retained state. I did not simulate a physical power cut, contact paid providers, load real GPU models or test a packaged release. No application code changed.
