ALTER TABLE `data_retention_plans` ADD COLUMN `recalculationStartedAt` datetime DEFAULT NULL AFTER `recalculatedAt`;
