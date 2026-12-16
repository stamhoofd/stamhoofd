CREATE TABLE `data_retention_planned_item_parts` (
  `plannedItemId` varchar(36) NOT NULL,
  `objectId` varchar(36) NOT NULL,
  PRIMARY KEY (`objectId`, `plannedItemId`),
  KEY `plannedItemId` (`plannedItemId`),
  CONSTRAINT `data_retention_planned_item_parts_ibfk_1` FOREIGN KEY (`plannedItemId`) REFERENCES `data_retention_planned_items` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
