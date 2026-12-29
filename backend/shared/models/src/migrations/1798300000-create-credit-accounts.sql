CREATE TABLE `credit_accounts` (
  `id` varchar(36) NOT NULL,
  `organizationId` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT 'Organization where the credits can be used',
  `payingOrganizationId` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT 'Organization that owns the credits',
  `type` varchar(36) NOT NULL COMMENT 'What the credits can pay, see CreditType',
  `balance` int NOT NULL DEFAULT '0' COMMENT 'Price of the credits: cached sum of the mutations',
  `lowBalanceEmailAt` datetime DEFAULT NULL,
  `emptyBalanceEmailAt` datetime DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `organizations` (`organizationId`,`payingOrganizationId`,`type`),
  KEY `payingOrganizationId` (`payingOrganizationId`),
  CONSTRAINT `credit_accounts_ibfk_1` FOREIGN KEY (`organizationId`) REFERENCES `organizations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `credit_accounts_ibfk_2` FOREIGN KEY (`payingOrganizationId`) REFERENCES `organizations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
