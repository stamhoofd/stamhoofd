ALTER TABLE `data_retention_runs`
  ADD COLUMN `objectType` varchar(36) DEFAULT NULL AFTER `phase`,
  ADD COLUMN `periodStart` datetime DEFAULT NULL AFTER `cursor`;
