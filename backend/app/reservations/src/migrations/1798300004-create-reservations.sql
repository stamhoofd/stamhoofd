CREATE TABLE `reservations` (
  `id` varchar(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'Chosen by the browser, so a repeated request reserves nothing twice',
  `saleId` varchar(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `sessionId` varchar(36) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL COMMENT 'NULL for orders entered by an administrator or imported',
  `status` varchar(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'cart, payment, final, releasing or released',
  `items` json NOT NULL COMMENT 'What is in it: kept after the release, so a late payment can still be processed',
  `orderId` varchar(36) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `lineId` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL COMMENT 'Line of the order',
  `expiresAt` datetime(3) DEFAULT NULL COMMENT 'Only for carts',
  `heldSince` datetime(3) NOT NULL COMMENT 'Start of the cart, limits the total time',
  `statusSince` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `status_expiresAt` (`status`,`expiresAt`),
  KEY `saleId_sessionId_status` (`saleId`,`sessionId`,`status`),
  KEY `orderId` (`orderId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
