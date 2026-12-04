CREATE TABLE `uploaded_file_references` (
  `id` varchar(36) NOT NULL,
  `fileId` varchar(36) NOT NULL,
  `resourceType` varchar(64) NOT NULL,
  `resourceId` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `createdAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `fileId_resource` (`fileId`,`resourceType`,`resourceId`),
  KEY `resource` (`resourceType`,`resourceId`),
  CONSTRAINT `uploaded_file_references_ibfk_1` FOREIGN KEY (`fileId`) REFERENCES `uploaded_files` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
