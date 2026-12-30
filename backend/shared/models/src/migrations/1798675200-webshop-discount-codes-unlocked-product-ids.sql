ALTER TABLE `webshop_discount_codes`
ADD COLUMN `unlockedProductIds` json NULL AFTER `discounts`;
