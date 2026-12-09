ALTER TABLE `data_retention_planned_items` ADD COLUMN `objectCount` int NOT NULL DEFAULT 1 AFTER `fields`, ALGORITHM=INSTANT;
