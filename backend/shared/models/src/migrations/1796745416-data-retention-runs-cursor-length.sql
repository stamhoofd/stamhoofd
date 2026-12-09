-- The cursor of the payments planner also holds the counts of its counting phase
ALTER TABLE `data_retention_runs` MODIFY COLUMN `cursor` varchar(255) DEFAULT NULL;
