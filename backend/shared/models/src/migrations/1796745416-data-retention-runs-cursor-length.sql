-- The cursor of the payments planner holds its source next to the last id
ALTER TABLE `data_retention_runs` MODIFY COLUMN `cursor` varchar(255) DEFAULT NULL;
