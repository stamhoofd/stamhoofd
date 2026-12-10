ALTER TABLE `emails`
    ADD INDEX `emails_delivery_queue` (`status`, `sendAsEmail`, `deletedAt`);
