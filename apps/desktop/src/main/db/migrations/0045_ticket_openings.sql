-- Migration 0045: which message of a ticket is the ticket itself.
--
-- Giving a ticket to somebody writes its title and description into its conversation.
-- That message was known by its first words only. A person who began a comment with the
-- same words lost it: the comment did not show, and giving the ticket to somebody put
-- the description in its place. Now it is a row.
--
-- Backfill: the first message of a ticket where a person is the author and it begins the
-- way the app writes it, unless the log says that it was a comment. A log entry that
-- cannot be read is skipped.
--
-- Hand-authored, journaled, forward-only.
CREATE TABLE `ticket_openings` (
	`ticket_id` text PRIMARY KEY NOT NULL REFERENCES `tickets`(`id`) ON DELETE CASCADE,
	`message_id` text NOT NULL REFERENCES `messages`(`id`) ON DELETE CASCADE,
	`kind` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_ticket_openings_message` ON `ticket_openings` (`message_id`);
--> statement-breakpoint
INSERT INTO `ticket_openings` (`ticket_id`, `message_id`, `kind`)
SELECT `first`.`ticket_id`, `messages`.`id`, 'assignment'
FROM (
  SELECT
    `tickets`.`id` AS `ticket_id`,
    (
      SELECT `said`.`id` FROM `messages` AS `said`
      WHERE `said`.`thread_id` = `tickets`.`thread_id`
      ORDER BY `said`.`created_at`, `said`.`rowid`
      LIMIT 1
    ) AS `message_id`
  FROM `tickets`
) AS `first`
JOIN `messages` ON `messages`.`id` = `first`.`message_id`
WHERE `messages`.`author_kind` = 'user'
  AND substr(`messages`.`content`, 1, 10) = '**Ticket: '
  AND `messages`.`id` NOT IN (
    SELECT `message_id` FROM (
      SELECT CASE WHEN json_valid(`payload_json`) THEN json_extract(`payload_json`, '$.messageId') END AS `message_id`
      FROM `events`
      WHERE `event_type` = 'ticket.commentAdded'
    )
    WHERE `message_id` IS NOT NULL
  );
