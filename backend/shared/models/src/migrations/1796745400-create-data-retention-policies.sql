CREATE TABLE `data_retention_policies` (
  `id` varchar(36) NOT NULL,
  `tenantId` varchar(36) NOT NULL,
  `organizationId` varchar(36) DEFAULT NULL,
  `scopeId` varchar(36) NOT NULL,
  `key` varchar(255) NOT NULL,
  `months` int DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `tenant_scope_key` (`tenantId`, `scopeId`, `key`),
  KEY `organizationId` (`organizationId`),
  CONSTRAINT `data_retention_policies_ibfk_1` FOREIGN KEY (`organizationId`) REFERENCES `organizations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
