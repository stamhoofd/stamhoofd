CREATE TABLE `reservation_units` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `stockId` bigint unsigned NOT NULL,
  `seatKey` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `adminOnly` tinyint(1) NOT NULL DEFAULT '0' COMMENT 'Seat that only administrators can choose',
  `removed` tinyint(1) NOT NULL DEFAULT '0' COMMENT 'Seat that is gone from the seating plan: deleted once it is free',
  `reservationId` varchar(36) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL COMMENT 'NULL = free',
  PRIMARY KEY (`id`),
  KEY `stockId_reservationId` (`stockId`,`reservationId`),
  KEY `stockId_seatKey` (`stockId`,`seatKey`),
  KEY `reservationId` (`reservationId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
