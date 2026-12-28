-- Migration 0039: indexes for the lists that grow with use.
--
-- The thread list, one conversation, the members of a thread and the event
-- feed each read their whole table. At 200 threads and 20,000 messages the
-- thread list held the app for seconds. The two ticket indexes were declared
-- in schema.ts and never created.
--
-- Hand-authored, journaled, forward-only.
CREATE INDEX `idx_messages_thread_created` ON `messages` (`thread_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX `idx_thread_members_thread` ON `thread_members` (`thread_id`);
--> statement-breakpoint
CREATE INDEX `idx_events_company_created` ON `events` (`company_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX `idx_tickets_goal` ON `tickets` (`goal_id`);
--> statement-breakpoint
CREATE INDEX `idx_tickets_parent` ON `tickets` (`parent_ticket_id`);
