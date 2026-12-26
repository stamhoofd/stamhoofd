import { Group, Member, Organization, RegistrationInvitation } from '@stamhoofd/models';
import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createJoinedRelationFilter,
    SQL,
    SQLValueType,
} from '@stamhoofd/node-sql';
import { memberFilterCompilers } from './members.js';
import { baseGroupRelationFilterCompilers } from './shared/GroupRelationFilterCompilers.js';

export const memberJoin = SQL.join(Member.table).where(
    SQL.column(Member.table, 'id'),
    SQL.column(RegistrationInvitation.table, 'memberId'),
);

export const groupJoin = SQL.join(Group.table).where(
    SQL.column(Group.table, 'id'),
    SQL.column(RegistrationInvitation.table, 'groupId'),
);

export const organizationJoin = SQL.join(Organization.table).where(
    SQL.column(Organization.table, 'id'),
    SQL.column(RegistrationInvitation.table, 'organizationId'),
);

export const registrationInvitationFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    [
        'id',
        createColumnFilter({
            expression: SQL.column(RegistrationInvitation.table, 'id'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'organizationId',
        createColumnFilter({
            expression: SQL.column(RegistrationInvitation.table, 'organizationId'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'groupId',
        createColumnFilter({
            expression: SQL.column(RegistrationInvitation.table, 'groupId'),
            type: SQLValueType.String,
            nullable: false,
            // todo?
            // async checkPermission(filter) {
            //     await checkGroupIdFilterAccess(filter, PermissionLevel.Read);
            // },
        }),
    ],
    [
        'memberId',
        createColumnFilter({
            expression: SQL.column(RegistrationInvitation.table, 'memberId'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'createdAt',
        createColumnFilter({
            expression: SQL.column(RegistrationInvitation.table, 'createdAt'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
    ['member', createJoinedRelationFilter(memberJoin, memberFilterCompilers())],
    [
        'group',
        createJoinedRelationFilter(
            groupJoin,
            new Map([
                ...baseGroupRelationFilterCompilers,
                [
                    'id',
                    createColumnFilter({
                        expression: SQL.column('groups', 'id'),
                        type: SQLValueType.String,
                        nullable: false,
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
                // temporary keep filter for testing
                [
                    'deletedAt',
                    createColumnFilter({
                        expression: SQL.column('groups', 'deletedAt'),
                        type: SQLValueType.Datetime,
                        nullable: true,
                    }),
                ],
            ]),
        ),
    ],
]);
