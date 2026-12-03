CREATE TABLE `uploaded_file_checks` (
  `resourceType` varchar(64) NOT NULL,
  `resourceId` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `columns` varchar(500) NOT NULL,
  `createdAt` datetime NOT NULL,
  PRIMARY KEY (`resourceType`,`resourceId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
