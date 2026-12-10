ALTER TABLE `emails`
    ADD COLUMN `queuedAt` datetime NULL,
    ADD INDEX `emails_delivery_queue` (`status`, `sendAsEmail`, `deletedAt`);
