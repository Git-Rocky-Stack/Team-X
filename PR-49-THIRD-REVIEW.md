# Team-X PR #49 · Third engineering review

**Request changes.** Two reproducible data-loss cases should block the merge. A Windows restore can overwrite a file it just verified, and a repeat upload can overwrite an earlier entry's edits. I also found 12 P2 issues and two P3 issues across restore selection, spending, dispatch, review, local models and chat.

Reviewed December 24, 2026. [PR #49](https://github.com/Git-Rocky-Stack/Team-X/pull/49) was open. **The fixes are local.** GitHub still pointed to the [second review](PR-49-SECOND-REVIEW.md) revision at both checks. All nine remote checks apply to that revision only.

| Scope | Evidence |
| --- | --- |
| Base | `main` at `8063798fef6934edaac600869f77b702f004f980` |
| Published PR | `design/console-fidelity` at `c2b415ef5a9edc338f92b2b9038ee67ab4d3fbaf`, 63 commits and 1,267 changed files |
| Local fixes reviewed | 84 tracked files changed from that head, including the two staged deletions. 1,567 additions and 735 deletions. Also reviewed and ran the untracked `turn-start.test.ts` and `turn-task.test.ts`. |
| Review method | Risk-based review of the PR with emphasis on the local fixes. All 16 findings below have reproductions. File references under `main/` and `renderer/` start at `apps/desktop/src/` and refer to this working copy. |

The findings cover the behavior of the proposed release. Some underlying behavior already existed on `main`, including the upload overwrite, routine budget mismatch, ID-only scan instruction, context truncation and server readiness race. The new restore, durable queue and associated changes expose additional failure cases. The IDs below are independent of earlier rounds.

## P1 · Prevent data loss before merging

### T01 · Restore overwrites verified edits when two Windows names refer to one file

**Reproduced with native SQLite and Windows files.** I used the vault's hash-prefixed paths for `plan.md`, `PLAN.md` and `copy.md`, all originally containing the same text. The first two names resolved to one file. I edited that file in the vault and created a backup. I verified the backup contained the edit. Applying it returned true, but the installed plan contained the original text from `copy.md`.

`main/services/backup.ts:88–93,111–116` accepts another file with the original upload hash as evidence for the second spelling. `main/services/backup-restore.ts:205–226` tracks staged names by exact string. After validating the edited plan, it reconstructs the second spelling from the original hash, overwriting the same Windows destination. Both individual hash checks succeed.

**Fix and test.** Record which backup file each alias actually referred to at capture time. Before reconstructing any extra path, check whether it already resolves to a staged file. Refuse conflicting contents and verify the final staged inventory after all writes. Test the three-name case above, including a move to a case-sensitive volume.

### T02 · Uploading another copy can destroy the existing vault file

**Reproduced in two tests.** I uploaded `brief.md` containing “hello”, edited the stored file, then uploaded the original from another directory. The earlier entry's edit disappeared. In a separate test I started with a verified entry and simulated saving the source between hashing and copying it. The second upload succeeded and both entries failed verification.

`main/services/vault.ts:417–425,450–451,477–488` hashes the source, then copies directly over a destination shared with earlier rows. The new serialization protects against a racing removal. It still allows replacement of an existing file and trusts the earlier source hash.

**Fix and test.** Copy to a unique temporary file first. Derive length, hash and indexed text from that copy. Reuse an existing destination only if its current contents match. Preserve divergent files under separate identities or reject the upload without overwriting anything. Assert the first entry's bytes after both scenarios.

## P2 · Restore and spending

### T03 · Restart can install a different valid backup than the one selected

I requested restore of A, moved A aside, then put a second complete Team-X backup B at the same path before startup. Restore returned true and installed B's extra database row. A still existed separately. This requires replacement of the folder between selection and application, for example during a sync.

`main/services/backup.ts:174–179` validates the selection. `main/services/backup-restore.ts:104–107,314–318,344` retains only the path as the source identifier and validates whatever is there again. Persist the selected manifest's digest through recovery, compare before swapping, and reject a changed selection with both live stores intact. Include database and log identity for legacy backups without content hashes.

### T04 · A new model call can start after a budget pause

I held prompt preparation, recorded a second run costing $6 against a $5 auto-pausing cap and confirmed both a budget pause and a fresh refusal from the governance service. There had been zero provider calls for the waiting turn. Releasing the prompt started one and it finished successfully.

`main/orchestrator/index.ts:213–220,467–481` checks spending before preparation. The final check at `index.ts:182–191` and `run-turn.ts:225–229` covers shutdown, archive, employment and closure. Recheck admission and applicable pauses at the last point before opening a run. Hold the original request through an approval wait, release the slot and verify one eventual call after approval. Test a hard cap with auto-pause off too.

### T05 · Routine ticket work can run past the routine's own cap

A ticket linked to a routine had already spent $6 against a $5 routine cap with workspace-wide pausing off. Admission with the routine ID refused the call. Asking for another turn in that ticket succeeded and took the routine ledger to $7. The budget detail promises “Stops work charged to it” in this mode.

`main/orchestrator/index.ts:213–220` supplies company and employee only. `main/services/budget-governance-service.ts:311–326` adds the routine when billing. Resolve the same payer for admission and accounting, including recovered turns. Verify that unrelated tickets remain usable.

## P2 · Queue and recovery

### T06 · Stop or archive can be undone while a turn is preparing

I stopped a turn with context assembly held open. Stop returned true and the waiting list emptied. After the shutdown timeout, its persisted request remained. A new orchestrator recovered it and invoked the provider. In another test I archived, dropped queued turns and restored the workspace before releasing the prompt. The original call started.

`main/orchestrator/index.ts:518–535,585–591,639–652,694–699` delays removing the stopped request until preparation settles. Archive removes pending work, while a preparing turn only sees the eventual company status. Persist cancellation when accepted, abort affected preparation and prevent a later callback from reviving it. Test shutdown with a preparation promise that never resolves and immediate unarchive. Preserve ordinary unfinished work on quit.

### T07 · Queue write failures leave an acknowledged message or a phantom run

I used SQLite triggers to fail one statement at a time. With a failed insert into `turn_requests`, `chatSend` returned a message ID and the waiting list showed one item. After restart the message remained but nobody answered it. With a failed delete, no provider call occurred, yet one run stayed `running` and the request remained pending.

`main/ipc/handlers/chat.ts:85–92,111–116,161` stores the message separately. `main/orchestrator/index.ts:295–309,518–522,603–605` logs failed inserts and consumes a request after `main/orchestrator/run-agent.ts:245–264` opens the run. Commit message plus request before acknowledging delivery. Make consuming a request and opening its run atomic, or roll back the run on failure. Keep the UI retryable without duplicating the message.

### T08 · Scan for Work reaches the model without the ticket requirements

I ran a scan with actual tickets, the dispatcher, orchestrator, AI SDK and mocked HTTP. The full outgoing bodies contained the ticket IDs. Neither the distinct title nor the description appeared, including with context packing enabled and optional retrieval absent.

`main/orchestrator/proactive-dispatch.ts:173–174,396–414` creates an independent thread and asks the model to review an ID. `main/services/context-assembler-service.ts:281–298` looks for a ticket linked to that thread. Persist the source ticket link on the proactive work and supply its current requirements explicitly. Assert the title and description reach the provider without search or external tools.

### T09 · A scan still dispatches tickets closed during an earlier reply

I started with two unassigned open tickets. During the first HTTP request I closed the second. The scan still sent the second ID to the model and reported two successful dispatches.

`main/services/proactive-trigger-service.ts:506–521,581–596` takes one snapshot and awaits each full reply. The new proactive thread also prevents `main/orchestrator/index.ts:168–174` from finding the closed ticket. Refresh eligibility before each handoff and at actual start. Test closing or assigning ticket two while ticket one waits. Expect one call and a count of one.

### T10 · A cancelled schedule still runs after queue recovery

I handed a due entry to `startScheduledWork` while dispatch was paused, changed its status to `cancelled`, confirmed that state and restarted. The provider still received the original instruction to start work.

`main/boot/scheduled-work.ts:21–44` checks the entry once. `main/db/repos/turn-requests.ts:14–31` retains no schedule reference. `main/ipc/handlers/schedule.ts:219–225,246–253,269–271` cancels the wakeup only. Carry the entry and occurrence identity into the queue and check cancellation, completion, reassignment and rescheduling at dispatch. Test live and recovered queues.

### T11 · Removing a ticket participant leaves their assignment in the queue

I added Iris to Omar's ticket through the ticket handlers with dispatch paused, removed her and confirmed she was absent from thread membership. After recovery Iris received “Iris was added to this ticket.” as the final instruction.

`main/ipc/handlers/tickets.ts:348–365,403–434` removes membership without invalidating the queued request. `main/orchestrator/run-turn.ts:112–121,203–207` clears the current ticket ID for a nonparticipant but still runs the call. Cancel pending membership-dependent work for that employee and ticket on removal. Recheck it after preparation and keep the other participants' turns.

## P2 · Prompt contents, reviews and model capacity

### T12 · The current instruction can be cut off without warning

I sent a draft containing 7,000 filler characters and ending in “DO NOT SEND THIS.” With the default 4,096-token memory setting the provider received just 6,880 characters ending in an ellipsis, losing that final constraint. The unpacked path sent the whole message. The full task alone fit the overall target under the app's token estimate.

`main/services/context-packer-service.ts:82–101,161–178` applies the 42% history allowance to the current task too. `main/orchestrator/thread-memory.ts:95–109` forwards the truncated text. Reserve the complete current request before allocating the rest to history and retrieved material. If the request alone cannot fit, tell the sender before executing it. Assert the actual final instruction at the HTTP boundary.

### T13 · A stale rejection can still escalate a plan

I started a review at closure time 5 with two recorded plan failures and a threshold of three. The summary callback changed the ticket to a later completion at time 9. The reopen guard worked, yet the result said `escalated: true`, the failure count reached three and `task.escalated` fired.

`main/services/planner-tools/review-deliverable.ts:119–146` conditions reopening on the completion but increments the tracker and publishes the verdict separately. Require a current completion for those side effects too. Mark stale reviews as superseded and assert no escalation, no extra failure and no current rejection on the later completion.

### T14 · Lowering the local model limit can silently leave two servers in one slot

With two live fake servers I reduced capacity to one and made the oldest refuse to stop. The resize resolved successfully. Status showed one loaded model and a limit of one, while both servers remained alive.

`packages/local-gguf-runtime/src/pool/lru-pool.ts:69–103,112–125,212–221` counts failed stops when loading a replacement, but the resize loop counts only active entries and a load. `main/services/local-gguf/pool-service.ts:254–256` then saves the limit. Count still-live processes during resize. Either stop another eligible server or return a clear pending or failed result with the occupied capacity. Verify eventual exit and retry.

## P3 · Recovery and visibility

### T15 · A server that exits immediately after its ready line stays cached

A fake child emitted “model loaded” followed immediately by exit code 1 before the readiness poll. I awaited the handle's exit promise. The pool still listed it and another acquire returned the identical dead handle without another spawn.

`packages/local-gguf-runtime/src/runtime/server-lifecycle.ts:176–204,290–293` lets the ready line win over exit and attaches the crash handler afterward. Reject an already exited child and observe exit continuously through handoff to the pool. Assert the next acquire starts a new process.

### T16 · Reloading during a running reply hides Stop until another token arrives

In jsdom I observed Stop after `work.started`, reset the renderer's volatile turn state and reopened the same direct thread with no waiting requests. The drawer showed Send and no Stop. The next token restored Stop. A silent tools phase or delayed first token can leave the user without that control.

`main/orchestrator/index.ts:649–662` returns preparing and pending requests. `renderer/src/features/chat/use-direct-chat.ts:39–45,61–70` relies on local events for active replies. Hydrate the active run ID together with waiting messages on mount. Reload after start, withhold tokens and verify Stop works before any subsequent event.

## Round-two disposition

The targeted regressions for all 13 original examples passed locally. Remaining issues below are distinct variants or related paths. The policy question about removing “Ask me above” also has a clear resolution in the editor, admission logic and tests. A cap without that setting is final.

| Prior ID | Result for the original example | Related third-round evidence |
| --- | --- | --- |
| R01 | Windows case variants survive deletion. The last removal cleans up the file. | T01–T02 cover restore and upload. |
| R02 | Missing, duplicate and inconsistent manifest entries fail before swap. | T01 and T03 |
| R03 | Version 2 ignores a stray log. Version 1 still replays its log. | No repeat found. |
| R04 | A real `work_scan` reached mocked HTTP with a user-role instruction and persisted a reply. | T08–T09 |
| R05 | The prior request expires at the cap and clicking the old ID fails. | T04–T05 involve admission. |
| R06 | Omitted usage produced a positive estimated company ledger amount with a test price. Explicit zero has separate coverage. | No repeat found. |
| R07 | A still-archived workspace and a fired employee both block preparation from reaching the model. | T06 covers restoration during preparation. |
| R08 | Closing a linked ticket suppresses waiting work in live dispatch and recovery. | T09–T11 involve different links or invalidation events. |
| R09 | Two real scheduled entries in one DM reached the provider in order after restart. | T12 |
| R10 | Follow-ups go to main immediately and healthy queue writes survive restart. | T06–T07 |
| R11 | A recovered pending turn shows its hold reason and Stop. | T16 concerns an active run. |
| R12 | A later completion stays closed after a delayed rejection. | T13 |
| R13 | A refused stop blocks a competing one-slot load, with retry and late exit covered. | T14–T15 |

## Verification and limits

| Check | Result |
| --- | --- |
| Windows, Node 26.15.0, pnpm 9.15.9 | Existing dependencies, local working copy |
| `pnpm test --reporter=dot` | 5,911 passed, five skipped. 463 passing files and two skipped files. |
| `pnpm typecheck`, `pnpm lint`, `pnpm lint:eslint` | Passed. Biome checked 1,305 files. |
| Strict claims, links, file sizes, role-pack signature | 229 verified claims, 65 documents, 734 production files with five capped exceptions, signature valid |
| Git whitespace checks | Passed against HEAD, the base and the published comparison |
| Additional audit probes | 29 observations in eight temporary files. These asserted the behavior described above, including defective results. All temporary files were removed. |

I used native SQLite for restore, the migrated sql.js database for repository and orchestration tests, temporary Windows folders, mocked HTTP, fake providers and child processes, controlled waits and jsdom. Restart tests used the recovery entry points against retained data. The renderer test simulated lost state. Worker-dependent checks were rerun with subprocess access after sandbox restrictions. I did not test live cloud accounts, real GPU loads, physical power loss or a packaged local release. Cross-platform CI and Electron smoke results belong to the published head. No application files were changed by this review.
