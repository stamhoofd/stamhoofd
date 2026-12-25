CREATE TABLE `sequence_counters` (
    `series` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
    `lastNumber` bigint unsigned NOT NULL,
    PRIMARY KEY (`series`),
    CHECK (`lastNumber` BETWEEN 1 AND 9007199254740991)
) ENGINE=InnoDB;
