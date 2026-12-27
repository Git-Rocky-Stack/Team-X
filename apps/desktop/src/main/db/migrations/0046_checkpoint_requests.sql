-- Migration 0046: which request a checkpoint is about.
--
-- A turn that waits for a budget approval leaves a checkpoint with what it was asked. That
-- was matched by its text and its conversation, so correcting one request changed the
-- checkpoint of another with the same words, and a colleague on the same ticket read it.
--
-- Checkpoints of an older version stay without a request. Turns that still wait leave a
-- new one when the app starts.
--
-- Hand-authored, journaled, forward-only.
ALTER TABLE `run_checkpoints` ADD COLUMN `message_id` text REFERENCES `messages`(`id`) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX `idx_run_checkpoints_message` ON `run_checkpoints` (`message_id`);
