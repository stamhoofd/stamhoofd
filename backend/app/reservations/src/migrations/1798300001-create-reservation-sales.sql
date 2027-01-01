CREATE TABLE `reservation_sales` (
  `id` varchar(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'Id of the webshop',
  `status` varchar(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'active' COMMENT 'active or paused: a paused sale gives no new reservations',
  `version` bigint unsigned NOT NULL DEFAULT '0' COMMENT 'When the API read the webshop, so an older message never replaces a newer one',
  `createdAt` datetime(3) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
