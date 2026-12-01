ALTER TABLE `documents`
  ADD COLUMN `belcotaxHash` varchar(64) DEFAULT NULL,
  ADD COLUMN `belcotaxExpectedHash` varchar(64) DEFAULT NULL;
