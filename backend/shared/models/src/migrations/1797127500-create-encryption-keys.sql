-- A security key (hardware key or passkey) of an organization, or of the platform when organizationId is NULL.
-- Data is encrypted for publicKey. The private key is only stored encrypted with a secret that never leaves
-- the physical key (WebAuthn PRF), so the server cannot decrypt.
CREATE TABLE `encryption_keys` (
  `id` varchar(36) NOT NULL,
  `organizationId` varchar(36) DEFAULT NULL,
  `name` varchar(255) NOT NULL,
  `type` varchar(36) NOT NULL,
  `algorithm` tinyint unsigned NOT NULL,
  `publicKey` text NOT NULL,
  `encryptedPrivateKey` text NOT NULL,
  `prfSalt` varchar(255) NOT NULL,

  -- Base64url is case sensitive
  `credentialId` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `credentialPublicKey` text NOT NULL,
  `counter` int unsigned NOT NULL DEFAULT '0',
  `transports` text DEFAULT NULL,
  `rpId` varchar(255) NOT NULL,
  `createdByUserId` varchar(36) DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `credentialId` (`credentialId`),
  KEY `organizationId` (`organizationId`),
  KEY `createdByUserId` (`createdByUserId`),
  CONSTRAINT `encryption_keys_ibfk_1` FOREIGN KEY (`organizationId`) REFERENCES `organizations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `encryption_keys_ibfk_2` FOREIGN KEY (`createdByUserId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
