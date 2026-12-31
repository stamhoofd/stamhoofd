import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import { SQLTranslatedString } from '../helpers/SQLTranslatedString.js';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createExistsFilter,
    SQL,
    SQLValueType,
} from '@stamhoofd/node-sql';

/**
 * The name in the language of the request. Has to be the same expression for filtering and sorting, because the next
 * page is requested with a filter on the last name.
 */
export const eventNameExpression = new SQLTranslatedString(SQL.column('name'), '$.value');

export const eventFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    [
        'id',
        createColumnFilter({
            expression: SQL.column('id'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'name',
        createColumnFilter({
            expression: eventNameExpression,
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        // The name in all languages
        'searchIndex',
        createColumnFilter({
            expression: SQL.column('searchIndex'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'organizationId',
        createColumnFilter({
            expression: SQL.column('organizationId'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
    [
        'startDate',
        createColumnFilter({
            expression: SQL.column('startDate'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
    [
        'endDate',
        createColumnFilter({
            expression: SQL.column('endDate'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
    [
        'groupIds',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('meta'), '$.value.groups[*].id'),
            type: SQLValueType.JSONArray,
            nullable: true,
        }),
    ],
    [
        'groupId',
        createColumnFilter({
            expression: SQL.column('groupId'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
    [
        'webshopId',
        createColumnFilter({
            expression: SQL.column('webshopId'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
    [
        'typeId',
        createColumnFilter({
            expression: SQL.column('typeId'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'defaultAgeGroupIds',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('meta'), '$.value.defaultAgeGroupIds'),
            type: SQLValueType.JSONArray,
            nullable: true,
        }),
    ],
    [
        'organizationTagIds',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('meta'), '$.value.organizationTagIds'),
            type: SQLValueType.JSONArray,
            nullable: true,
        }),
    ],
    [
        'minAge',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('meta'), '$.value.minAge'),
            type: SQLValueType.JSONNumber,
            nullable: true,
        }),
    ],
    [
        'maxAge',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('meta'), '$.value.maxAge'),
            type: SQLValueType.JSONNumber,
            nullable: true,
        }),
    ],
    [
        'meta.visible',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('meta'), '$.value.visible'),
            type: SQLValueType.JSONBoolean,
            nullable: false,
        }),
    ],
    [
        'meta.allowNonMembers',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('meta'), '$.value.allowNonMembers'),
            type: SQLValueType.JSONBoolean,
            nullable: true,
        }),
    ],
    [
        'meta.attendanceEnabled',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('meta'), '$.value.attendanceEnabled'),
            type: SQLValueType.JSONBoolean,
            // Events of before this setting existed
            nullable: true,
        }),
    ],
    [
        'meta.attendanceByMembers',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('meta'), '$.value.attendanceByMembers'),
            type: SQLValueType.JSONBoolean,
            nullable: true,
        }),
    ],
    [
        'meta.attendanceDaysBefore',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('meta'), '$.value.attendanceDaysBefore'),
            type: SQLValueType.JSONNumber,
            nullable: true,
        }),
    ],
    [
        'group',
        createExistsFilter(
            SQL.select()
                .from(SQL.table('groups'))
                .where(SQL.column('id'), SQL.column('events', 'groupId')),
            new Map([
                ...baseSQLFilterCompilers,
                [
                    'organizationId',
                    createColumnFilter({
                        expression: SQL.column('organizationId'),
                        type: SQLValueType.String,
                        nullable: false,
                    }),
                ],
                [
                    'status',
                    createColumnFilter({
                        expression: SQL.column('status'),
                        type: SQLValueType.String,
                        nullable: false,
                    }),
                ],
                [
                    'registrationStartDate',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column('settings'),
                            '$.value.registrationStartDate',
                        ),
                        type: SQLValueType.JSONNumber,
                        nullable: true,
                    }),
                ],
                [
                    'registrationEndDate',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column('settings'),
                            '$.value.registrationEndDate',
                        ),
                        type: SQLValueType.JSONNumber,
                        nullable: true,
                    }),
                ],
                [
                    'preRegistrationsDate',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column('settings'),
                            '$.value.preRegistrationsDate',
                        ),
                        type: SQLValueType.JSONNumber,
                        nullable: true,
                    }),
                ],
                [
                    'periodId',
                    createColumnFilter({
                        expression: SQL.column('periodId'),
                        type: SQLValueType.String,
                        nullable: false,
                    }),
                ],
            ]),
        ),
    ],
    [
        'webshop',
        createExistsFilter(
            SQL.select()
                .from(SQL.table('webshops'))
                .where(SQL.column('id'), SQL.column('events', 'webshopId')),
            new Map([
                ...baseSQLFilterCompilers,
                [
                    'status',
                    createColumnFilter({
                        expression: SQL.jsonExtract(SQL.column('meta'), '$.value.status'),
                        type: SQLValueType.JSONString,
                        nullable: false,
                    }),
                ],
                [
                    'availableUntil',
                    createColumnFilter({
                        expression: SQL.jsonExtract(SQL.column('meta'), '$.value.availableUntil'),
                        type: SQLValueType.JSONNumber,
                        nullable: true,
                    }),
                ],
                [
                    'openAt',
                    createColumnFilter({
                        expression: SQL.jsonExtract(SQL.column('meta'), '$.value.openAt'),
                        type: SQLValueType.JSONNumber,
                        nullable: true,
                    }),
                ],
            ]),
        ),
    ],
]);
