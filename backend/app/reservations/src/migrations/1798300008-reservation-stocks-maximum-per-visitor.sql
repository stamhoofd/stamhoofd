ALTER TABLE `reservation_stocks`
ADD COLUMN `maximumPerVisitor` int unsigned DEFAULT NULL COMMENT 'Most units one visitor can hold at the same time' AFTER `capacity`;
