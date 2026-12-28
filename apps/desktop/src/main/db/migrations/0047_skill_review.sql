-- Migration 0047: a skill that nobody reviewed is switched off.
--
-- Under Balanced a new skill was on at once, and only marked as waiting for review, so
-- its text was in every prompt while its requests were still open. A skill now has to be
-- on and trusted.
--
-- One that was in use stays in use when a person approved everything it asks for and has
-- taken none of it back since. With any doubt it is off, and says "Needs review": an open
-- or denied request, something that was never asked about, nothing asked for at all, or a
-- list that cannot be read. An unreadable list stands for one entry that nobody approved.
--
-- Running this again changes nothing.
--
-- Hand-authored, journaled, forward-only.
UPDATE `extensions` SET `trust_state` = 'trusted'
WHERE `kind` = 'skill' AND `enabled` = 1 AND `trust_state` = 'pending-review'
  AND EXISTS (
    SELECT 1 FROM `authority_requests` WHERE `authority_requests`.`extension_id` = `extensions`.`id`
  )
  AND NOT EXISTS (
    SELECT 1 FROM `authority_requests`
    WHERE `authority_requests`.`extension_id` = `extensions`.`id`
      AND `authority_requests`.`status` <> 'approved'
  )
  AND NOT EXISTS (
    SELECT 1 FROM (
      SELECT 'capability' AS `kind`, `value` FROM json_each(CASE
        WHEN NOT json_valid(`extensions`.`requested_capabilities_json`) THEN '[null]'
        WHEN json_type(`extensions`.`requested_capabilities_json`) <> 'array' THEN '[null]'
        ELSE `extensions`.`requested_capabilities_json` END)
      UNION ALL
      SELECT 'path' AS `kind`, `value` FROM json_each(CASE
        WHEN NOT json_valid(`extensions`.`requested_paths_json`) THEN '[null]'
        WHEN json_type(`extensions`.`requested_paths_json`) <> 'array' THEN '[null]'
        ELSE `extensions`.`requested_paths_json` END)
    ) AS `asked`
    WHERE NOT EXISTS (
      SELECT 1 FROM `authority_requests`
      JOIN `authority_grants` ON `authority_grants`.`scope_kind` = 'extension'
        AND `authority_grants`.`scope_id` = `authority_requests`.`extension_id`
        AND `authority_grants`.`resource_kind` = `authority_requests`.`resource_kind`
        AND `authority_grants`.`resource_id` = `authority_requests`.`resource_id`
        AND `authority_grants`.`permission` = 'allow'
      WHERE `authority_requests`.`extension_id` = `extensions`.`id`
        AND `authority_requests`.`resource_kind` = `asked`.`kind`
        AND `authority_requests`.`resource_id` = `asked`.`value`
    )
  );
--> statement-breakpoint
UPDATE `extensions` SET `enabled` = 0
WHERE `kind` = 'skill' AND `enabled` = 1 AND `trust_state` = 'pending-review';
