-- Group direction and name direction are independent. The id follows the group.
ALTER TABLE members
    ADD INDEX members_year_name (
        organizationId,
        (COALESCE(NULLIF(JSON_VALUE(details, '$.value.trackingYear' RETURNING SIGNED NULL ON ERROR), 0), YEAR(birthDay))),
        firstName, lastName, id
    ),
    ADD INDEX members_year_name_reverse (
        organizationId,
        (COALESCE(NULLIF(JSON_VALUE(details, '$.value.trackingYear' RETURNING SIGNED NULL ON ERROR), 0), YEAR(birthDay))),
        firstName DESC, lastName DESC, id
    );
