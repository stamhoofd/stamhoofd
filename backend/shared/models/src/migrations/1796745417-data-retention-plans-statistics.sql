ALTER TABLE `data_retention_plans` ADD COLUMN `statistics` json NULL AFTER `executedCounts`, ALGORITHM=INSTANT;
