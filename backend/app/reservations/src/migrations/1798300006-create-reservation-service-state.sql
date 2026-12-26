CREATE TABLE `reservation_service_state` (
  `id` tinyint unsigned NOT NULL,
  `heartbeatAt` datetime(3) NOT NULL COMMENT 'Last round of the release job, shared by all processes',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
