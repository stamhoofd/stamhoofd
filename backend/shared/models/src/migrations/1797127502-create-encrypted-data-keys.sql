-- The data key of an encrypted item, wrapped for one security key. Every item has one row for every key of its level.
CREATE TABLE `encrypted_data_keys` (
  `id` varchar(36) NOT NULL,
  `dataId` varchar(36) NOT NULL,
  `keyId` varchar(36) NOT NULL,
  `wrappedKey` text NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `dataId_keyId` (`dataId`,`keyId`),
  KEY `keyId` (`keyId`),
  CONSTRAINT `encrypted_data_keys_ibfk_1` FOREIGN KEY (`dataId`) REFERENCES `encrypted_data` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `encrypted_data_keys_ibfk_2` FOREIGN KEY (`keyId`) REFERENCES `encryption_keys` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
