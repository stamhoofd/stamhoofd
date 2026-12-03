ALTER TABLE `organizations`
ADD COLUMN `inactivityNoticeAt` datetime NULL,
ADD COLUMN `terminatedAt` datetime NULL,
ADD COLUMN `anonymizedAt` datetime NULL;
