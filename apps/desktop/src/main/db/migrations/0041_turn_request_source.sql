-- Migration 0041: what a queued turn is for.
--
-- A request said who answers which message, and not why it was made. So a turn
-- for a schedule entry still ran after the entry was cancelled, and one for a
-- ticket found by a scan after somebody had taken the ticket.
--
-- `source_kind` is 'schedule' or 'work-scan', `source_id` the entry or the
-- ticket, and `source_at` the time an entry was planned for: the same entry at
-- another time is asked for anew. All three are null for any other turn, and for
-- the requests of an older version, which run as before.
--
-- Hand-authored, journaled, forward-only.
ALTER TABLE `turn_requests` ADD COLUMN `source_kind` text;
--> statement-breakpoint
ALTER TABLE `turn_requests` ADD COLUMN `source_id` text;
--> statement-breakpoint
ALTER TABLE `turn_requests` ADD COLUMN `source_at` integer;
