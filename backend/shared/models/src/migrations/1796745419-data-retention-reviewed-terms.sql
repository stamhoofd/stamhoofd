ALTER TABLE `data_retention_policies` ADD COLUMN `reviewedMonths` int DEFAULT NULL AFTER `months`;
ALTER TABLE `data_retention_planned_items` ADD COLUMN `termStart` varchar(36) DEFAULT NULL AFTER `startAt`;
