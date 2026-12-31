CREATE TABLE `testInsertOrGet` (
    `id` int unsigned NOT NULL AUTO_INCREMENT,
    `tenant` varchar(32) NOT NULL,
    `name` varchar(32) NOT NULL,
    `label` varchar(32) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `tenantName` (`tenant`, `name`),
    UNIQUE KEY `label` (`label`)
) ENGINE=InnoDB;
