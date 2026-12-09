-- Data retention deletes old payments: the lines of a payout belong to the bookkeeping of Stamhoofd and stay
ALTER TABLE `payment_settlements` ADD CONSTRAINT `payment_settlements_ibfk_2` FOREIGN KEY (`paymentId`) REFERENCES `payments` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;
