-- Ticket sales that couldn't be canceled before: the order was canceled, or a newer one replaced it. For failed registrations
-- we don't know whether UiTPAS registered them.
UPDATE `webshop_uitpas_numbers`
JOIN `webshop_orders` ON `webshop_orders`.`id` = `webshop_uitpas_numbers`.`orderId`
LEFT JOIN `webshop_uitpas_numbers` AS `newer` ON `newer`.`orderId` = `webshop_uitpas_numbers`.`orderId`
    AND `newer`.`uitpasNumber` = `webshop_uitpas_numbers`.`uitpasNumber`
    AND `newer`.`uitpasEventUrl` = `webshop_uitpas_numbers`.`uitpasEventUrl`
    AND `newer`.`ticketSaleId` IS NOT NULL
    AND `newer`.`registeredAt` > `webshop_uitpas_numbers`.`registeredAt`
SET
    `webshop_uitpas_numbers`.`cancellationFailedAt` = IF(
        `webshop_uitpas_numbers`.`ticketSaleId` IS NOT NULL
            AND (`webshop_orders`.`status` IN ('Canceled', 'Deleted') OR `newer`.`id` IS NOT NULL),
        NOW(),
        NULL
    ),
    `webshop_uitpas_numbers`.`registrationUnknownSince` = IF(
        `webshop_uitpas_numbers`.`ticketSaleId` IS NULL AND `webshop_uitpas_numbers`.`uitpasTariffId` IS NOT NULL,
        `webshop_orders`.`createdAt`,
        NULL
    )
WHERE `webshop_uitpas_numbers`.`uitpasEventUrl` IS NOT NULL;
