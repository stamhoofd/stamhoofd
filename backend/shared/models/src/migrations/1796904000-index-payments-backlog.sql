ALTER TABLE `payments`
    ADD INDEX `payments_pending_backlog` (`status`, `type`, `method`, `createdAt`);
