ALTER TABLE `documents`
  ADD COLUMN `belcotaxHash` varchar(64) DEFAULT NULL,
  ADD COLUMN `belcotaxRefusedHash` varchar(64) DEFAULT NULL;
