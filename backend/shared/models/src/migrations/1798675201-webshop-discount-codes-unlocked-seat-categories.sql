ALTER TABLE `webshop_discount_codes`
ADD COLUMN `unlockedSeatCategories` json NULL AFTER `unlockedProductIds`;
