import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createJoinedRelationFilter,
    SQL,
    SQLConcat,
    SQLScalar,
    SQLValueType,
} from '@stamhoofd/node-sql';
import { User } from '@stamhoofd/models';
import { DataRetentionObjectType } from '@stamhoofd/structures';

import { createDataRetentionPlannedItemsFilter } from './data-retention-planned-items.js';
import { organizationFilterCompilers } from './organizations.js';

const permissions = SQL.column('users', 'permissions');

// Left join: platform accounts don't have an organization
const organizationJoin = SQL.leftJoin('organizations').where(
    SQL.column('organizations', 'id'),
    SQL.column('users', 'organizationId'),
);

/**
 * Filters for the accounts overview: of the administration portal, and of the accounts in the data retention plan of an
 * organization, which GetUserAccountsEndpoint limits to a few of these.
 *
 * Kept apart from userFilterCompilers: those are also reachable through the member filters, where
 * filtering on the email address or permissions of a user would leak them.
 */
export const userAccountFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    [
        'id',
        createColumnFilter({
            expression: SQL.column('users', 'id'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'organization',
        createJoinedRelationFilter(organizationJoin, organizationFilterCompilers, {
            doesRelationAlwaysExist: false,
        }),
    ],
    [
        'name',
        createColumnFilter({
            expression: new SQLConcat(
                SQL.coalesce(SQL.column('users', 'firstName'), new SQLScalar('')),
                new SQLScalar(' '),
                SQL.coalesce(SQL.column('users', 'lastName'), new SQLScalar('')),
            ),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'firstName',
        createColumnFilter({
            expression: SQL.column('users', 'firstName'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
    [
        'lastName',
        createColumnFilter({
            expression: SQL.column('users', 'lastName'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
    [
        'email',
        createColumnFilter({
            expression: SQL.column('users', 'email'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'lastActiveAt',
        createColumnFilter({
            expression: SQL.column('users', 'lastActiveAt'),
            type: SQLValueType.Datetime,
            nullable: true,
        }),
    ],
    [
        'hasOrganizationPermissions',
        createColumnFilter({
            expression: SQL.if(
                SQL.jsonLength(permissions, '$.value.organizationPermissions'),
                '>',
                0,
            )
                .then(1)
                .else(0),
            type: SQLValueType.Boolean,
            nullable: false,
        }),
    ],
    [
        'hasPlatformPermissions',
        createColumnFilter({
            expression: SQL.if(
                SQL.jsonType(SQL.jsonExtract(permissions, '$.value.globalPermissions')),
                'OBJECT',
            )
                .then(1)
                .else(0),
            type: SQLValueType.Boolean,
            nullable: false,
        }),
    ],
    [
        'hasPlatformResponsibilities',
        createColumnFilter({
            expression: SQL.if(
                SQL.jsonLength(permissions, '$.value.globalPermissions.responsibilities'),
                '>',
                0,
            )
                .then(1)
                .else(0),
            type: SQLValueType.Boolean,
            nullable: false,
        }),
    ],
    [
        'dataRetentionPlannedItems',
        createDataRetentionPlannedItemsFilter(DataRetentionObjectType.User, User.table),
    ],
]);
