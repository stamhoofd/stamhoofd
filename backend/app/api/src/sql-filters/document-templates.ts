import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import { baseSQLFilterCompilers, createColumnFilter, SQL, SQLValueType } from '@stamhoofd/node-sql';

export const documentTemplateFilterCompilers: SQLFilterDefinitions = new Map([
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
            expression: SQL.jsonExtract(SQL.column('settings'), '$.value.name'),
            type: SQLValueType.JSONString,
            nullable: false,
        }),
    ],
    [
        'year',
        createColumnFilter({
            expression: SQL.column('year'),
            type: SQLValueType.Number,
            nullable: false,
        }),
    ],
    [
        'organizationId',
        createColumnFilter({
            expression: SQL.column('organizationId'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'updatedAt',
        createColumnFilter({
            expression: SQL.column('updatedAt'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
    [
        'createdAt',
        createColumnFilter({
            expression: SQL.column('createdAt'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
    [
        'deletedAt',
        createColumnFilter({
            expression: SQL.column('deletedAt'),
            type: SQLValueType.Datetime,
            nullable: true,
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
        'type',
        createColumnFilter({
            expression: SQL.jsonExtract(
                SQL.column('privateSettings'),
                '$.value.templateDefinition.type',
            ),
            type: SQLValueType.JSONString,
            nullable: false,
        }),
    ],
]);
