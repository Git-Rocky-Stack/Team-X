-- Migration 0038: whether a run's cost is a real price.
--
-- cost_usd is 0 both for a free local model and for a model the pricing table
-- does not know. cost_status tells them apart: known | estimated | unknown.
--
-- Backfill: a run that used tokens and cost nothing had no price, unless its
-- model runs on this machine. The ledger takes the status of its run.
--
-- Hand-authored, journaled, forward-only.
ALTER TABLE `runs` ADD COLUMN `cost_status` text DEFAULT 'known' NOT NULL;
--> statement-breakpoint
ALTER TABLE `budget_ledger_entries` ADD COLUMN `cost_status` text DEFAULT 'known' NOT NULL;
--> statement-breakpoint
UPDATE `runs`
SET `cost_status` = 'unknown'
WHERE CAST(`cost_usd` AS real) = 0
  AND (`prompt_tokens` + `completion_tokens` + `cache_read_tokens` + `cache_write_tokens`) > 0
  AND `provider` <> 'test-mode'
  AND `provider` NOT LIKE 'ollama%'
  AND `provider` NOT LIKE 'local-gguf%'
  AND `provider` NOT IN (
    SELECT `id` FROM `providers`
    WHERE `kind` IN ('ollama', 'local-gguf') OR `privacy_tier` = 'local'
  );
--> statement-breakpoint
UPDATE `budget_ledger_entries`
SET `cost_status` = 'unknown'
WHERE `run_id` IN (SELECT `id` FROM `runs` WHERE `cost_status` = 'unknown');
