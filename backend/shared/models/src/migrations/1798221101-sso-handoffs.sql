CREATE TABLE `sso_handoffs` (
    `id` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `authTokenUserId` varchar(36) DEFAULT NULL,
    `payload` mediumtext NOT NULL,
    `expiresAt` datetime(3) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY (`authTokenUserId`),
    KEY (`expiresAt`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;
