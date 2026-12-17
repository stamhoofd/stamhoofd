ALTER TABLE `data_retention_plans`
  ADD COLUMN `currentCounts` json NULL AFTER `executedCounts`,
  ADD COLUMN `cancelledCounts` json NULL AFTER `currentCounts`,
  ADD COLUMN `heldCounts` json NULL AFTER `cancelledCounts`,
  ALGORITHM=INSTANT;
