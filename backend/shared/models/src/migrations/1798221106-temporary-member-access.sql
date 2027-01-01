CREATE TABLE `temporary_member_access` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `userId` varchar(36) NOT NULL,
    `memberId` varchar(36) NOT NULL,
    `level` varchar(16) NOT NULL,
    `validUntil` datetime(3) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `user_member_level` (`userId`, `memberId`, `level`),
    KEY `validUntil` (`validUntil`),
    FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (`memberId`) REFERENCES `members` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
