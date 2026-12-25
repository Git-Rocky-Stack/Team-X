# Team-X PR #49 · Second engineering review

**Request changes.** Four issues warrant holding the merge. A Windows vault deletion can break a second upload, two restore paths can install data that differs from the backup, and proactive work scans fail before reaching the model. Nine more findings affect spending, queued work, ticket review and local model capacity.

Reviewed December 23, 2026. [PR #49](https://github.com/Git-Rocky-Stack/Team-X/pull/49) was open. GitHub and the checkout agreed on the revisions at the beginning and end of the sweep.

| Comparison | Revision | Scope |
| --- | --- | --- |
| Base | `8063798fef6934edaac600869f77b702f004f980` | `main` |
| Previous review | `2936b4b0851cceb86b3d12b4108391491b919f22` | [Original 20 findings](PR-49-ENGINEERING-REVIEW.md) |
| Reviewed head | `c2b415ef5a9edc338f92b2b9038ee67ab4d3fbaf` | 63 commits, 1,267 files, 78,732 additions and 97,493 deletions |
| Since the first review | `2936b4b..c2b415e` | 20 commits, 182 files, 6,517 additions and 1,335 deletions |

The IDs below belong to this sweep. References to the earlier review use its original numbers. Paths starting with `main/` or `renderer/` are relative to `apps/desktop/src/`. Line numbers refer to the reviewed head. I reproduced the behavior in each finding with isolated tests. The tests used fixtures for external systems. The observations cover the current PR, including gaps in workflows that already existed on the base branch.

## P1 · Merge blockers

### R01 · Deleting one upload can remove the only copy of another

**Windows, real files and SQLite.** I uploaded identical content from two directories under the names `Été.md` and `été.md`. The second upload verified successfully. Removing the first left the second database row in place with no file on disk.

`main/db/repos/vault.ts:143–154` checks path reuse with SQLite `lower()`. It handled the ASCII examples in the suite but missed this pair. Windows resolved both names to one file. `main/services/vault.ts:578–581` consequently unlinked the shared file. In the other direction, on a case-sensitive filesystem a case-insensitive string comparison can leave a separate file behind.

**Fix and test.** Give uploads a stable shared storage identity independent of display names. For existing rows, compare actual file identity before unlinking a potentially shared path. Keep the Windows case above and verify the last removal also cleans up on a case-sensitive volume.

### R02 · Restore can discard a vault file that is present in the backup

**Real SQLite and temporary vaults.** I made a two-file version 2 backup and requested restore. I then removed only the `plan.md` entry from the JSON file list. The manifest still reported two files and the backup still held both files. I edited the live plan so it no longer matched the original hash and added a newer database row. Restore returned true, replaced the database and left the installed vault without `plan.md`.

`main/services/backup-contents.ts:230–241` checks only listed files and returns `addsUp: true` without reconciling the list with the declared count and total bytes. `main/services/backup-restore.ts:214–229` treats the missing entry as an absence at backup time and quietly skips it when the live file differs. The normal test that removes a listed file from disk now passes. This case changes the inventory itself.

**Fix and test.** Before any swap, reconcile unique listed paths, counts and sizes, accounting for the file-manager metadata exception. Distinguish files known to be absent at creation from an incomplete inventory. Require the damaged-list case to preserve both live stores, including when the list changes after the restart request.

### R03 · A version 2 restore can install rows from an unrelated write-ahead log

**Real SQLite.** I created a version 2 backup, checkpointed the live database, changed a note and copied only that later SQLite write-ahead log beside the backup database. The backup database and its manifest were unchanged. Restore succeeded and the restored note contained the later text.

`main/services/backup-restore.ts:153–161` verifies the database hash, then copies any adjacent `team-x.sqlite-wal`. The checkpoint in `checkDatabase` applies those pages to the verified copy. A stray log from a different point in time can therefore change the selected snapshot. Version 1 genuinely needs support for a separate log.

**Fix and test.** Gate log replay on the backup version. For version 2, refuse an unexpected nonempty log or stage only the verified standalone database. Preserve the existing version 1 log test and add a version 2 test with a valid later log.

### R04 · Scan for Work fails before the first provider request

**Real dispatcher, orchestrator, context assembly, context packing and AI SDK with mocked HTTP.** A `work_scan` on a new proactive thread returned `enqueue_failed` with `AI_InvalidPromptError: Invalid prompt: messages must not be empty`. The HTTP mock recorded zero requests. A separate adapter-only test reproduced the same error.

`main/orchestrator/proactive-dispatch.ts:396–430` writes the only instruction as a system message and enqueues a chat. `main/services/context-blocks.ts:28–31` preserves its role. `packages/provider-router/src/sdk-stream.ts:151–156` moves every system message into instructions, leaving an empty conversation. The dispatcher's happy-path test mocks the enqueue call, so it never reaches this boundary.

**Fix and test.** Preserve system attribution in the audit trail and supply the actionable trigger as a user-role task to the model. Run the real dispatcher through a mocked SDK endpoint and assert that the request includes the ticket instruction and that the reply is persisted.

## P2 · Spending and accounting

### R05 · A click on an earlier request can authorize spending past the cap

**Real approval inbox and budget repositories.** With a $5 cap and a $2 approval line, $3 of spend produced a high-priority request. I retained its ID, then recorded another $3, as can happen when a second in-flight run finishes. The request became critical under the same ID. Submitting the original approval released the workspace and allowed more spending at $6.

`main/services/budget-admission.ts:200–205` updates the waiting request in place. `renderer/src/features/autonomy/approval-detail.tsx:37–45` sends the ID without an expected revision. `main/services/approval-inbox-service.ts:342–355` checks ownership and pending status, so a click before the UI refreshes approves materially different terms. The existing test for a decision already made below the cap covers a different sequence.

**Fix and test.** Expire the previous ID and create a new one when the authorization changes, or require a matching revision when recording a decision. Submit the stale ID after crossing the cap and verify that work stays paused until the new terms are approved.

### R06 · A successful paid-model response with omitted usage is recorded as known zero

**Real OpenAI-compatible adapter and SDK, mocked HTTP, pricing table and SQLite.** I sent a 4,000-character prompt to a provider configured with the priced model `claude-sonnet-4-6`. Its reply contained “Hello” and no usage block. The governed call succeeded with zero input tokens, zero output tokens, zero dollars, cost status `known` and zero unpriced runs in the budget overview.

`packages/provider-router/src/sdk-stream.ts:112–127,208–210` converts absent counts to zeros. `main/orchestrator/turn-bill.ts:143–145` takes the final usage instead of estimating from the text. `main/db/repos/runs.ts:151–165` knows the model price, and `main/services/budget-governance-service.ts:292–301` skips the zero amount. This also affects successful calls outside the interrupted-call cases from the first review.

**Fix and test.** Preserve whether usage was reported for each request. Estimate missing usage from the prompt and reply when possible, otherwise mark it unknown. Retain explicit zero charges and free local calls. Assert the final run and ledger with an SDK fixture that omits usage.

## P2 · Work, chat and review

### R07 · Archiving or firing during prompt preparation still lets a new call start

**Two tests with a delayed prompt and a fake provider.** I held `resolveSystemPrompt` after the queue selected a turn. In one test I archived the workspace and called `dropQueuedTurns`. In the other I fired the employee. Releasing the prompt produced one provider call and a successful reply in each case. No provider request had started when the status changed.

`main/orchestrator/index.ts:402–408,599–604` checks archive status and removes the turn from the waiting list. `main/orchestrator/run-turn.ts:150–182,212–237` reads staff and company state before awaiting the prompt, tools and memory. The turn is already beyond the reach of queue removal and the old records are still used.

**Fix and test.** Recheck workspace and employment immediately before opening the run, or cancel preparing turns when either status changes. Exercise both changes during prompt and retrieval waits. Require zero provider calls and no replay on restart.

### R08 · Closing a waiting ticket only stops its work if the app restarts

**SQLite and orchestrator.** I queued an instruction on an open ticket, closed the ticket while dispatch was paused, then resumed. The provider was asked to start the work. The existing restart test drops this same request.

`main/boot/queued-turns.ts:19–26` compares closure time with request time. The live dispatch path at `main/orchestrator/index.ts:352–408` never makes that check. The same action therefore has different costs depending on whether the user restarted.

**Fix and test.** Use the same eligibility check for recovered and in-memory requests. Retain questions sent after closure. Run the same paused-ticket scenario with and without restart and require the same result.

### R09 · Two scheduled tasks in one thread lose their individual prompts

**Two real scheduled entries, one employee, one direct thread, fake provider.** I queued two different schedule entries while paused and restarted. Two requests survived. The first call ended its input with the second schedule's instruction. The second call ended its input with the first assistant reply, “Done.” The first instruction was earlier in the history, with nothing identifying it as the task for that call.

`main/boot/scheduled-work.ts:27–44` appends both messages and `main/db/repos/turn-requests.ts:26–40` preserves their IDs. `main/orchestrator/run-turn.ts:176–188` loads the entire current history, and `main/orchestrator/thread-memory.ts:84–103` packs the latest turns by thread. Neither selects the instruction by the stored message ID. This can lead to answering the same instruction twice or overlooking an older one.

**Fix and test.** Pass the trigger ID into both history paths and make its content the explicit task for that turn. Test two entries sent to the same employee before dispatch, including after recovery and with a small context limit. Assert the instruction for each call, in order.

### R10 · A follow-up accepted by Queue disappears on renderer restart

**Renderer test with a mocked IPC bridge.** During a reply, I typed a follow-up and clicked Queue. The text was in the renderer store and no send IPC had happened. Resetting to the initial renderer state removed the only queued copy. I simulated renderer replacement by resetting the in-memory store.

`renderer/src/features/chat/composer.tsx:44–46` clears the composer immediately. `renderer/src/store/app-store.ts:234,336–339` holds the text in memory. `renderer/src/features/chat/direct-messages.ts:36–46` first posts it when the previous reply ends. The new SQLite queue cannot recover a message it has never received.

**Fix and test.** Persist the follow-up before clearing the composer and acknowledge delivery by ID. Reload while a previous reply is running or held for budget approval, then finish it and verify exactly one delivery of the follow-up.

### R11 · A recovered waiting message offers no Stop control or reason

**Renderer test.** With a fresh chat store and the correct thread open, I delivered the same `work.queued` event used for a paused request. The drawer showed Send, no reason and no Stop button. Even replaying the event after mount did not restore the controls.

`main/boot/orchestrator.ts:246–254` recovers requests at startup. `renderer/src/store/direct-chats.ts:72–79` discards the event if the chat does not already exist in memory. `renderer/src/features/chat/use-direct-chat.ts:57–69` derives busy state from that store and running turns. A waiting turn has not started, so it supplies neither.

**Fix and test.** Hydrate pending requests and their hold reasons from the main process. Let a queued event establish a waiting chat when appropriate. Reopen a paused workspace, stop the recovered turn and confirm it stays cancelled on the next boot.

### R12 · A delayed rejection can reopen a newer completion

**Planner tool with a controlled summary callback.** I started a rejection for a completed ticket describing version 1. While the summary was pending, I moved the ticket to In Progress and finished version 2 with a new closure time. The version 1 rejection reopened version 2, cleared the new closure time and emitted `ticket.reopened`.

`main/services/planner-tools/review-deliverable.ts:64–72,103–122` checks that the ticket is Done twice. `main/db/repos/tickets.ts:219–225` also checks only the current status. The existing test catches a ticket left In Progress, but a second completion passes both guards.

**Fix and test.** Bind the review to the completion revision and condition the reopen on that revision. A stale result should leave the later closure intact and emit no reopen event.

## P2 · Local model capacity

### R13 · A server that refuses to exit gives up its memory slot anyway

**Real server lifecycle and one-slot pool with a fake child and timers.** Both termination signals returned false and no exit event arrived. After the five-second grace period and two-second forced-stop wait, the pool spawned the second server and listed only that one. The first process had never confirmed exit.

`packages/local-gguf-runtime/src/runtime/server-lifecycle.ts:169–175` discards the final exit result. `packages/local-gguf-runtime/src/pool/lru-pool.ts:50–66,96–101` removes the stopping entry when the promise settles, including on failure. This can exceed the configured model limit under memory pressure. The command runner has a separate termination path.

**Fix and test.** Return an explicit failure on unconfirmed exit. Keep the slot occupied until an exit or a verified process check, and surface the blocked load. Cover a refused kill, a late exit and a successful retry.

## One policy decision to document

With a $5 cap and a $2 approval line, I approved $6 in spend and then cleared “Ask me above” while keeping the cap. The existing exception still permitted work, the helper check returned unblocked and the workspace stayed unpaused. `main/services/budget-admission.ts:106–109,328–345` honors a same-cap decision before evaluating the hard stop. If exceptions last through the month even after switching to a hard stop, show that in the editor. Otherwise invalidate the exception. I excluded this behavior from the 13 defects because the intended lifetime is unclear.

## Disposition of the first review

The original cases have targeted changes. The table distinguishes the specific behavior covered by the current code and tests from remaining issues in the broader workflow. I used the current suite and source review for this comparison. The previous review's temporary fixtures were unavailable.

| Original ID | Evidence at this head | Remaining concern |
| --- | --- | --- |
| 01 | A missing, truncated or changed listed file now fails validation. | R02 and R03 still compromise restore integrity. |
| 02 | A persisted request state distinguishes committed cleanup from rollback. Failed finalization blocks startup in the lock tests. | No repeat of the original replay case. |
| 03 | Due-work queries exclude archived companies. Dispatch checks again after provider resolution. | R07 covers a later wait. |
| 04 | Pending requests retain recipient, kind and message ID across boots, including reassignment to a previous owner. | R08–R11 cover delivery and UI gaps. |
| 05 | Prior-month requests expire and the new month gets a fresh decision. | R05 involves a change within one month. |
| 06 | Lowering a cap now reconciles requests with the pause. | See R05 and the exception lifetime question. |
| 07 | Mixed OpenRouter charges use per-request prices, including explicit zero. | R06 concerns absent usage. |
| 08 | Interrupted helpers and minutes use the shared call meter. | R06 concerns successful replies. |
| 09 | Nested planner calls receive admission and their own run accounting. The boot test checks that they count once. | No repeat found. |
| 10 | Reopening clears former owners. Meeting tickets recheck employment after minutes. | R07 and R12 cover different timing windows. |
| 11 | Assignment clears the previous close time and publishes the reopen transition. | No repeat found. |
| 12 | The permission preset change uses one transactional operation with rollback coverage. | No repeat found. |
| 13 | Permission controls remount for each workspace, isolating typed and pending folder selections. | No repeat found. |
| 14 | Restore plans against live and backed-up vaults, including empty vaults and later workspaces. | R02 makes validating the inventory important. |
| 15 | Capacity changes now count an in-progress load and wait for stopping handles. | R13 covers a failed stop. |
| 16 | Dashboard totals use all tickets, including blocked tickets without an assignee. | No repeat found. |
| 17 | Recent-run queries include older active runs. The dashboard preserves them beyond six cards. | No repeat found. |
| 18 | Commands wait for process-tree confirmation or report uncertainty after a timeout. | R13 concerns the separate model server lifecycle. |
| 19 | Routine startup reads pending request rows. Migration 0040 performs a one-time DM backfill. | No large-database timing measurement. |
| 20 | The scenario and video guide point to Settings → Data → Archived workspaces. | No repeat found. |

## Verification and limits

| Check | Result |
| --- | --- |
| GitHub | All nine checks passed, including Ubuntu, macOS, Windows, Electron smoke, both analysis jobs, CodeQL, policy and claims. |
| Local environment | Windows, Node 26.15.0, pnpm 9.15.9, existing dependencies. |
| `pnpm test --reporter=dot` | 5,840 passed and 5 skipped, across 462 passing and 2 skipped files. |
| `pnpm typecheck`, `pnpm lint`, `pnpm lint:eslint` | Passed. Biome checked 1,305 files. |
| Claims, links, file size | 228 claims verified, 65 documents checked, 735 production files checked with 5 capped exceptions. |
| Role-pack verification and `git diff --check origin/main...HEAD` | Passed. |
| Additional review tests | 16 observations in nine temporary files. Two tests covered R04, two covered R07, and one covered the open policy question. Assertions captured the observed behavior. Temporary files were removed. |

This was a risk-based review of the full PR with particular attention to the 182 files changed since the previous review. It sampled the renderer and documentation. I used temporary files, SQLite, mocked HTTP, fake providers, controlled timing and jsdom. I did not exercise live cloud accounts, actual GPU loads, physical power failures or a packaged release. Cross-platform CI and Electron smoke results came from GitHub. Worker-dependent checks were rerun with subprocess access after sandbox failures. No application code was changed.
