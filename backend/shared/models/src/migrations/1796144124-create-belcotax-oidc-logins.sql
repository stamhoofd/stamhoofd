CREATE TABLE `belcotax_oidc_logins` (
  `id` varchar(36) NOT NULL,
  `state` varchar(64) NOT NULL,
  `nonce` varchar(64) NOT NULL,
  `codeVerifier` varchar(128) NOT NULL,
  `organizationId` varchar(36) DEFAULT NULL,
  `companyNumber` varchar(10) NOT NULL,
  `userId` varchar(36) NOT NULL,
  `redirectUri` varchar(1024) NOT NULL,
  `spaState` varchar(255) NOT NULL,
  `expiresAt` datetime NOT NULL,
  `createdAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `state` (`state`),
  KEY `expiresAt` (`expiresAt`),
  CONSTRAINT `belcotax_oidc_logins_ibfk_1` FOREIGN KEY (`organizationId`) REFERENCES `organizations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `belcotax_oidc_logins_ibfk_2` FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
