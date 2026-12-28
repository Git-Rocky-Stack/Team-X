-- Migration 0040: the queue of turns, kept across a restart.
--
-- The queue lived in memory, and the next start guessed from the last message
-- of every conversation who was still to answer. That could ask the wrong
-- person, or nobody. Now each request is a row until its turn starts.
--
-- Backfill: the direct messages an older version closed on. It recognised them
-- the same way: a person wrote last, to somebody who still works there. OR
-- IGNORE, because nothing in `thread_members` keeps somebody from being listed twice.
--
-- Hand-authored, journaled, forward-only.
CREATE TABLE `turn_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`thread_id` text NOT NULL REFERENCES `threads`(`id`) ON DELETE CASCADE,
	`employee_id` text NOT NULL REFERENCES `employees`(`id`) ON DELETE CASCADE,
	`message_id` text NOT NULL REFERENCES `messages`(`id`) ON DELETE CASCADE,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_turn_requests_message` ON `turn_requests` (`thread_id`, `employee_id`, `message_id`);
--> statement-breakpoint
CREATE INDEX `idx_turn_requests_employee` ON `turn_requests` (`employee_id`);
--> statement-breakpoint
CREATE INDEX `idx_turn_requests_message` ON `turn_requests` (`message_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `turn_requests` (`kind`, `thread_id`, `employee_id`, `message_id`, `created_at`)
SELECT 'chat', `threads`.`id`, `employees`.`id`, `messages`.`id`, `messages`.`created_at`
FROM `threads`
JOIN `companies` ON `companies`.`id` = `threads`.`company_id` AND `companies`.`status` <> 'archived'
JOIN `messages` ON `messages`.`rowid` = (
  SELECT `latest`.`rowid` FROM `messages` AS `latest`
  WHERE `latest`.`thread_id` = `threads`.`id`
  ORDER BY `latest`.`created_at` DESC, `latest`.`rowid` DESC
  LIMIT 1
)
JOIN `thread_members` ON `thread_members`.`thread_id` = `threads`.`id` AND `thread_members`.`member_kind` = 'employee'
JOIN `employees` ON `employees`.`id` = `thread_members`.`member_id`
  AND `employees`.`company_id` = `threads`.`company_id`
  AND `employees`.`status` NOT IN ('fired', 'archived')
  AND `employees`.`is_system` = 0
WHERE `threads`.`kind` = 'dm'
  AND `messages`.`author_kind` = 'user'
  AND trim(`messages`.`content`) <> ''
ORDER BY `messages`.`created_at`;
