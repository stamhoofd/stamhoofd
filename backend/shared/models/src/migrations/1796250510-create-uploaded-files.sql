CREATE TABLE `uploaded_files` (
  `id` varchar(36) NOT NULL,
  `server` varchar(255) NOT NULL,
  `path` varchar(700) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `isPrivate` tinyint(1) NOT NULL,
  `organizationId` varchar(36) DEFAULT NULL,
  `userId` varchar(36) DEFAULT NULL,
  `size` bigint NOT NULL DEFAULT '0',
  `unlinkedAt` datetime DEFAULT NULL,
  `deletedAt` datetime DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `path` (`path`),
  KEY `organizationId` (`organizationId`),
  KEY `createdAt` (`createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
