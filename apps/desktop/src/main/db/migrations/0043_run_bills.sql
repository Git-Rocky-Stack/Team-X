-- Migration 0043: who pays for a run, and whether the budgets know of it.
--
-- The runtime profile and the routine that pay for a run were looked up once it had
-- ended. By then somebody could be bound to another profile, which was charged
-- instead. And a run whose cost could not be entered in every budget was left at
-- that. Now both are a row, written when the run opens, and a finished run stays
-- open here until its cost is entered everywhere.
--
-- No backfill: a run without a row is from an older version, which entered its cost
-- when it ended.
--
-- Hand-authored, journaled, forward-only.
CREATE TABLE `run_bills` (
	`run_id` text PRIMARY KEY NOT NULL REFERENCES `runs`(`id`) ON DELETE CASCADE,
	`runtime_profile_id` text,
	`ticket_id` text,
	`posted_at` integer
);
--> statement-breakpoint
CREATE INDEX `idx_run_bills_posted` ON `run_bills` (`posted_at`);
