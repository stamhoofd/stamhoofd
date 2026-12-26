CREATE TABLE `reservation_carts` (
  `sessionId` varchar(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'The visitor. A session belongs to one sale',
  `version` bigint unsigned NOT NULL COMMENT 'Counted by the browser, so an older cart never replaces a newer one',
  `changedAt` datetime(3) NOT NULL,
  PRIMARY KEY (`sessionId`),
  KEY `changedAt` (`changedAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
