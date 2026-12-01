import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import { baseSQLFilterCompilers, createColumnFilter, SQL, SQLValueType } from '@stamhoofd/node-sql';
import { SQLTranslatedString } from '../../helpers/SQLTranslatedString.js';

/**
 * Columns of a joined `groups` table, for filters that reach a group through a relation.
 * The group id is not included, because its permission check differs per relation.
 */
export const baseGroupRelationFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    [
        'type',
        createColumnFilter({
            expression: SQL.column('groups', 'type'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'name',
        createColumnFilter({
            expression: new SQLTranslatedString(SQL.column('groups', 'settings'), '$.value.name'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
    [
        'status',
        createColumnFilter({
            expression: SQL.column('groups', 'status'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'defaultAgeGroupId',
        createColumnFilter({
            expression: SQL.column('groups', 'defaultAgeGroupId'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
]);
