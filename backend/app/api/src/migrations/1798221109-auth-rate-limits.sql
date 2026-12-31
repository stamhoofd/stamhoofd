CREATE TABLE `auth_rate_limits` (
    `keyHash` binary(32) NOT NULL,
    `expiresAt` bigint unsigned NOT NULL,
    `count` int unsigned NOT NULL,
    PRIMARY KEY (`keyHash`, `expiresAt`),
    KEY `expiresAt` (`expiresAt`)
) ENGINE=InnoDB;
