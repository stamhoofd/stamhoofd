ALTER TABLE `emails`
    ADD COLUMN `allowMissingUnsubscribeButton` tinyint(1) NOT NULL DEFAULT 0;
