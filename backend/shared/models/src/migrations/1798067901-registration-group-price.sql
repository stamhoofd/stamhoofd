-- As for members, reversing the entire scan also reverses the row order.
ALTER TABLE registrations
    ADD INDEX registrations_group_price_date (
        groupId, deactivatedAt,
        (CAST(JSON_UNQUOTE(JSON_EXTRACT(groupPrice, '$.value.id')) AS CHAR(255) CHARACTER SET utf8mb4)),
        registeredAt, id
    ),
    ADD INDEX registrations_group_price_date_reverse (
        groupId, deactivatedAt,
        (CAST(JSON_UNQUOTE(JSON_EXTRACT(groupPrice, '$.value.id')) AS CHAR(255) CHARACTER SET utf8mb4)),
        registeredAt DESC, id
    );
