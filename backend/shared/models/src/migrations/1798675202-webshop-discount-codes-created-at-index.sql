ALTER TABLE `webshop_discount_codes`
ADD INDEX `webshopId_createdAt` (`webshopId`, `createdAt`, `id`);
