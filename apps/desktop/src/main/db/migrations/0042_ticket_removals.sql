-- Migration 0042: who was taken off a ticket.
--
-- Taking somebody off a ticket deleted their membership and nothing more. But a
-- comment also asks those who wrote there before, a scan gives an open ticket to
-- anybody, and a schedule entry put its assignee back. So they were soon on it
-- again. Now it is a row, until somebody adds them or gives them the ticket.
--
-- Backfill: the removals an older version logged, except of people who are on
-- the ticket again. A log entry that cannot be read is skipped.
--
-- Hand-authored, journaled, forward-only.
CREATE TABLE `ticket_removals` (
	`ticket_id` text NOT NULL REFERENCES `tickets`(`id`) ON DELETE CASCADE,
	`employee_id` text NOT NULL REFERENCES `employees`(`id`) ON DELETE CASCADE,
	`removed_at` integer NOT NULL,
	PRIMARY KEY (`ticket_id`, `employee_id`)
);
--> statement-breakpoint
CREATE INDEX `idx_ticket_removals_employee` ON `ticket_removals` (`employee_id`);
--> statement-breakpoint
INSERT INTO `ticket_removals` (`ticket_id`, `employee_id`, `removed_at`)
SELECT `tickets`.`id`, `employees`.`id`, max(`logged`.`at`)
FROM (
  SELECT
    CASE WHEN json_valid(`payload_json`) THEN json_extract(`payload_json`, '$.ticketId') END AS `ticket_id`,
    CASE WHEN json_valid(`payload_json`) THEN json_extract(`payload_json`, '$.employeeId') END AS `employee_id`,
    `created_at` AS `at`
  FROM `events`
  WHERE `event_type` = 'ticket.participantRemoved'
) AS `logged`
JOIN `tickets` ON `tickets`.`id` = `logged`.`ticket_id`
JOIN `employees` ON `employees`.`id` = `logged`.`employee_id`
WHERE `tickets`.`assignee_id` IS NOT `employees`.`id`
  AND NOT EXISTS (
    SELECT 1 FROM `thread_members`
    WHERE `thread_members`.`thread_id` = `tickets`.`thread_id`
      AND `thread_members`.`member_id` = `employees`.`id`
      AND `thread_members`.`member_kind` = 'employee'
  )
GROUP BY `tickets`.`id`, `employees`.`id`;
