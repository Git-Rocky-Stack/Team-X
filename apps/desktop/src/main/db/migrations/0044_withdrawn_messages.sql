-- Migration 0044: requests that are not to be done any more.
--
-- Stopping a message before it was answered left it in its conversation, and the next
-- message to the same employee sent both. The model read two requests in a row, with
-- nothing to say that the first had been called off. The chat still shows such a
-- message; a row here keeps it from every later turn of the employee, or of
-- everybody when `employee_id` is null.
--
-- No backfill: a message that got no answer may as well have failed, and then the
-- person may want it tried again.
--
-- Hand-authored, journaled, forward-only.
CREATE TABLE `withdrawn_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`message_id` text NOT NULL REFERENCES `messages`(`id`) ON DELETE CASCADE,
	`employee_id` text REFERENCES `employees`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `idx_withdrawn_messages_message` ON `withdrawn_messages` (`message_id`);
--> statement-breakpoint
CREATE INDEX `idx_withdrawn_messages_employee` ON `withdrawn_messages` (`employee_id`);
