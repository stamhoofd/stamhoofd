CREATE TABLE `reservation_stocks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `saleId` varchar(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `key` varchar(150) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'What can run out, e.g. product:<id>',
  `capacity` int unsigned DEFAULT NULL COMMENT 'NULL = no longer limited',
  `hasSeats` tinyint(1) NOT NULL DEFAULT '0' COMMENT 'Every unit is one specific seat',
  PRIMARY KEY (`id`),
  UNIQUE KEY `saleId_key` (`saleId`,`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
