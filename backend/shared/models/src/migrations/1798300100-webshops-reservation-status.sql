ALTER TABLE `webshops`
    ADD COLUMN `reservationStatus` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'Off';
