CREATE TABLE `credit_accounts` (
  `id` varchar(36) NOT NULL,
  `organizationId` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT 'Organization where the credits can be used',
  `payingOrganizationId` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT 'Organization that owns the credits',
  `VATPercentage` int NOT NULL COMMENT 'VAT that was paid when buying the credits. Zero when VATExcempt is set',
  `VATExcempt` varchar(36) DEFAULT NULL COMMENT 'Why no VAT was paid, see VATExcemptReason',
  `balance` int NOT NULL DEFAULT '0' COMMENT 'Price of the credits: cached sum of the valid mutations',
  `lastLowBalanceEmailAt` datetime DEFAULT NULL,
  `lastEmptyBalanceEmailAt` datetime DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `organizations` (`organizationId`,`payingOrganizationId`,`VATPercentage`,(ifnull(`VATExcempt`,''))),
  KEY `payingOrganizationId` (`payingOrganizationId`),
  CONSTRAINT `credit_accounts_ibfk_1` FOREIGN KEY (`organizationId`) REFERENCES `organizations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `credit_accounts_ibfk_2` FOREIGN KEY (`payingOrganizationId`) REFERENCES `organizations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
