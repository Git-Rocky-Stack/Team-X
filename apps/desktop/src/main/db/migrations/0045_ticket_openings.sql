-- Migration 0045: which message of a ticket is the ticket itself.
--
-- Giving a ticket to somebody writes its title and description into its conversation.
-- That message was known by its first words only. A person who began a comment with the
-- same words lost it: the comment did not show, and giving the ticket to somebody put
-- the description in its place. Now it is a row.
--
-- Backfill, only where something proves it. What is left out stays as it was written, and
-- a comment that is taken for the ticket is lost.
-- - Given by a person: the first message, when all of it is what the app writes. It says
--   what the ticket says now, or the log has an assignment at that moment. That nothing
--   in the log calls it a comment is no proof: before 1.1.1 no comment was logged.
-- - Handed over by a colleague or a plan: the first message that begins and ends the way
--   the app has written those since 2.0.10. Comments of a person were logged by then. What
--   an employee says never was, but the handover of one is marked as its own initiative.
-- A log entry that cannot be read is skipped.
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
WITH `log` AS MATERIALIZED (
  SELECT
    `event_type`,
    `created_at`,
    CASE WHEN json_valid(`payload_json`) THEN json_extract(`payload_json`, '$.ticketId') END AS `ticket_id`,
    CASE WHEN json_valid(`payload_json`) THEN json_extract(`payload_json`, '$.messageId') END AS `message_id`
  FROM `events`
  WHERE `event_type` IN ('ticket.commentAdded', 'ticket.assigned')
),
`comments` AS (
  SELECT `message_id` FROM `log`
  WHERE `event_type` = 'ticket.commentAdded' AND `message_id` IS NOT NULL
),
`first` AS (
  SELECT
    `tickets`.*,
    (
      SELECT `said`.`id` FROM `messages` AS `said`
      WHERE `said`.`thread_id` = `tickets`.`thread_id`
      ORDER BY `said`.`created_at`, `said`.`rowid`
      LIMIT 1
    ) AS `message_id`
  FROM `tickets`
)
SELECT `first`.`id`, `messages`.`id`, 'assignment'
FROM `first`
JOIN `messages` ON `messages`.`id` = `first`.`message_id`
WHERE `messages`.`author_kind` = 'user'
  AND substr(`messages`.`content`, 1, 10) = '**Ticket: '
  AND instr(`messages`.`content`, '**' || char(10, 10)) > 10
  AND `messages`.`id` NOT IN (SELECT `message_id` FROM `comments`)
  AND (
    `messages`.`content` IN (
      '**Ticket: ' || `first`.`title` || '**' || char(10, 10) || `first`.`description`,
      '**Ticket: ' || `first`.`title` || '**' || char(10, 10) || coalesce(nullif(`first`.`description`, ''), '(no description)')
    )
    OR EXISTS (
      SELECT 1 FROM `log`
      WHERE `log`.`event_type` = 'ticket.assigned'
        AND `log`.`ticket_id` = `first`.`id`
        AND abs(`log`.`created_at` - `messages`.`created_at`) <= 5000
    )
  );
--> statement-breakpoint
INSERT OR IGNORE INTO `ticket_openings` (`ticket_id`, `message_id`, `kind`)
SELECT `ticket_id`, `message_id`, 'delegation'
FROM (
  SELECT
    `tickets`.`id` AS `ticket_id`,
    (
      SELECT `said`.`id` FROM `messages` AS `said`
      WHERE `said`.`thread_id` = `tickets`.`thread_id`
        AND (`said`.`author_kind` = 'user' OR `said`.`is_agent_initiated` = 1)
        AND substr(`said`.`content`, 1, 13) = 'Delegated by '
        AND instr(`said`.`content`, ': **') > 13
        AND substr(`said`.`content`, -81) = 'Reply with your assessment, concrete next action, blockers, and expected handoff.'
      ORDER BY `said`.`created_at`, `said`.`rowid`
      LIMIT 1
    ) AS `message_id`
  FROM `tickets`
)
WHERE `message_id` IS NOT NULL
  AND `message_id` NOT IN (
    SELECT json_extract(`payload_json`, '$.messageId') FROM `events`
    WHERE `event_type` = 'ticket.commentAdded'
      AND json_valid(`payload_json`)
      AND json_extract(`payload_json`, '$.messageId') IS NOT NULL
  );
