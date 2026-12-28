-- Migration 0047: what is on without a review is switched off.
--
-- A skill now has to be on and trusted, and "trusted" has to mean that a person or the
-- chosen mode let it start. Three kinds of rows say so and are not true.
--
-- 1. Under Balanced a new skill was on at once and only marked as waiting for review, so its
--    text was in every prompt while its requests were still open. It stays in use when a
--    person approved everything it asks for and has taken none of it back since. With any
--    doubt it is off, and says "Needs review".
-- 2. Up to v3.5.0 an import took over from the package that an extension was on and trusted.
--    A package brings no files, and every installed skill has a folder with its own id, so
--    a skill without one was imported. The same holds for an MCP extension without a server.
-- 3. Up to v3.6.0 Balanced asked about folders and eight exact names. Any other name, "*"
--    too, was trusted without a question. Such a skill looks like one that was installed
--    under Autonomous, so it stays only while the mode is Autonomous. Otherwise it waits.
--
-- A skill that waits gets the requests it never had, so that a person can answer them.
-- A list that cannot be read stands for one entry that nobody approved.
--
-- Running this again changes nothing.
--
-- Hand-authored, journaled, forward-only.
CREATE TEMP VIEW `installed_skills` AS
SELECT `id` FROM `extensions`
WHERE `kind` = 'skill' AND substr(
  CASE WHEN json_valid(`manifest_json`) THEN json_extract(`manifest_json`, '$.snapshotDir') END,
  -1 - length(`id`)
) IN ('/' || `id`, '\' || `id`);
--> statement-breakpoint
CREATE TEMP VIEW `skill_wishes` AS
SELECT `extensions`.`id` AS `skill`, 'capability' AS `kind`,
  CASE `wish`.`type` WHEN 'text' THEN `wish`.`value` END AS `name`
FROM `extensions`, json_each(CASE
  WHEN NOT json_valid(`requested_capabilities_json`) THEN '[null]'
  WHEN json_type(`requested_capabilities_json`) <> 'array' THEN '[null]'
  ELSE `requested_capabilities_json` END) AS `wish`
WHERE `extensions`.`kind` = 'skill'
UNION ALL
SELECT `extensions`.`id`, 'path', CASE `wish`.`type` WHEN 'text' THEN `wish`.`value` END
FROM `extensions`, json_each(CASE
  WHEN NOT json_valid(`requested_paths_json`) THEN '[null]'
  WHEN json_type(`requested_paths_json`) <> 'array' THEN '[null]'
  ELSE `requested_paths_json` END) AS `wish`
WHERE `extensions`.`kind` = 'skill';
--> statement-breakpoint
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
    SELECT 1 FROM `skill_wishes`
    WHERE `skill_wishes`.`skill` = `extensions`.`id` AND NOT EXISTS (
      SELECT 1 FROM `authority_requests`
      JOIN `authority_grants` ON `authority_grants`.`scope_kind` = 'extension'
        AND `authority_grants`.`scope_id` = `authority_requests`.`extension_id`
        AND `authority_grants`.`resource_kind` = `authority_requests`.`resource_kind`
        AND `authority_grants`.`resource_id` = `authority_requests`.`resource_id`
        AND `authority_grants`.`permission` = 'allow'
      WHERE `authority_requests`.`extension_id` = `skill_wishes`.`skill`
        AND `authority_requests`.`resource_kind` = `skill_wishes`.`kind`
        AND `authority_requests`.`resource_id` = `skill_wishes`.`name`
    )
  );
--> statement-breakpoint
UPDATE `extensions` SET `trust_state` = 'pending-review'
WHERE `kind` = 'skill' AND `enabled` = 1 AND `trust_state` = 'trusted'
  AND `id` NOT IN (SELECT `id` FROM `installed_skills`);
--> statement-breakpoint
UPDATE `extensions` SET `trust_state` = 'pending-review'
WHERE `kind` = 'skill' AND `enabled` = 1 AND `trust_state` = 'trusted'
  AND NOT EXISTS (
    SELECT 1 FROM `settings`
    WHERE `key` = 'extensions_autonomy_mode' AND `value_json` = '"autonomous"'
  )
  AND EXISTS (
    SELECT 1 FROM `skill_wishes`
    WHERE `skill_wishes`.`skill` = `extensions`.`id`
      AND (`skill_wishes`.`kind` = 'path' OR `skill_wishes`.`name` IS NULL
        OR `skill_wishes`.`name` NOT IN ('filesystem.read', 'vault.search'))
      AND NOT EXISTS (
        SELECT 1 FROM `authority_requests`
        WHERE `authority_requests`.`extension_id` = `skill_wishes`.`skill`
          AND `authority_requests`.`resource_kind` = `skill_wishes`.`kind`
          AND `authority_requests`.`resource_id` = `skill_wishes`.`name`
      )
  );
--> statement-breakpoint
UPDATE `extensions` SET `enabled` = 0
WHERE `kind` = 'skill' AND `enabled` = 1 AND `trust_state` = 'pending-review';
--> statement-breakpoint
UPDATE `extensions` SET `enabled` = 0
WHERE `kind` = 'mcp' AND `enabled` = 1
  AND NOT EXISTS (SELECT 1 FROM `mcp_servers` WHERE `mcp_servers`.`id` = `extensions`.`runtime_ref_id`);
--> statement-breakpoint
INSERT INTO `authority_requests` (`id`, `extension_id`, `resource_kind`, `resource_id`,
  `requested_permission`, `status`, `reason`, `created_at`)
SELECT lower(hex(randomblob(16))), `skill`, `kind`, `name`, 'allow', 'pending',
  'Requested by installed skill manifest', CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM (SELECT DISTINCT `skill`, `kind`, `name` FROM `skill_wishes` WHERE `name` IS NOT NULL)
WHERE `skill` IN (SELECT `id` FROM `installed_skills`)
  AND `skill` IN (
    SELECT `id` FROM `extensions` WHERE `enabled` = 0 AND `trust_state` = 'pending-review'
  )
  AND NOT EXISTS (
    SELECT 1 FROM `authority_requests`
    WHERE `authority_requests`.`extension_id` = `skill`
      AND `authority_requests`.`resource_kind` = `kind`
      AND `authority_requests`.`resource_id` = `name`
  );
--> statement-breakpoint
DROP VIEW `skill_wishes`;
--> statement-breakpoint
DROP VIEW `installed_skills`;
