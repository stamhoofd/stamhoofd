CREATE TABLE `reservation_updates` (
    `type` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'webshop, import or order',
    `id` varchar(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'Id of the webshop or order',
    `webshopId` varchar(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `revision` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'Random and new for every change: only the one that was sent is removed',
    `attempts` int unsigned NOT NULL DEFAULT 0,
    `nextAttemptAt` datetime(3) NOT NULL,
    PRIMARY KEY (`type`, `id`),
    KEY `webshopId_nextAttemptAt` (`webshopId`, `nextAttemptAt`),
    KEY `nextAttemptAt` (`nextAttemptAt`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
