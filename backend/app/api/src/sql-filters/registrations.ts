import { Group, Member, Organization, Registration } from '@stamhoofd/models';
import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createExistsFilter,
    createJoinedRelationFilter,
    SQL,
    SQLValueType,
} from '@stamhoofd/node-sql';
import { baseRegistrationFilterCompilers } from './base-registration-filter-compilers.js';
import { memberFilterCompilers } from './members.js';
import { organizationFilterCompilers } from './organizations.js';
import { baseGroupRelationFilterCompilers } from './shared/GroupRelationFilterCompilers.js';

export const memberJoin = SQL.join(Member.table).where(
    SQL.column(Member.table, 'id'),
    SQL.column(Registration.table, 'memberId'),
);

export const groupJoin = SQL.join(Group.table).where(
    SQL.column(Group.table, 'id'),
    SQL.column(Registration.table, 'groupId'),
);

export const organizationJoin = SQL.join(Organization.table).where(
    SQL.column(Organization.table, 'id'),
    SQL.column(Registration.table, 'organizationId'),
);

export const registrationFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    ...baseRegistrationFilterCompilers,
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
                        expression: SQL.column('groupId'),
                        type: SQLValueType.String,
                        nullable: false,
                    }),
                ],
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
    /**
     * There is a bug in MySQL 8 that is fixed in 9.3
     * where EXISTS (select * from json_table(...)) does not work
     * To fix this, we do a double select with join inside the select
     * It is a bit slower, but it works for now.
     */
    [
        'options',
        createExistsFilter(
            SQL.select()
                .from(SQL.table('registrations', 'innerRegistrations'))
                .join(
                    SQL.join(
                        SQL.jsonTable(
                            SQL.jsonExtract(SQL.column('innerRegistrations', 'options'), '$.value'),
                            'options',
                        )
                            .addColumn('amount', 'INT', '$.amount')
                            .addColumn('optionId', 'TEXT', '$.option.id')
                            .addColumn('optionMenuId', 'TEXT', '$.optionMenu.id'),
                    ),
                )
                .where(SQL.column('innerRegistrations', 'id'), SQL.column('registrations', 'id')),
            new Map([
                ...baseSQLFilterCompilers,
                [
                    'amount',
                    createColumnFilter({
                        expression: SQL.column('options', 'amount'),
                        type: SQLValueType.Number,
                        nullable: false,
                    }),
                ],
                [
                    'option',
                    new Map([
                        ...baseSQLFilterCompilers,
                        [
                            'id',
                            createColumnFilter({
                                expression: SQL.column('options', 'optionId'),
                                type: SQLValueType.String,
                                nullable: false,
                            }),
                        ],
                    ]),
                ],
                [
                    'optionMenu',
                    new Map([
                        ...baseSQLFilterCompilers,
                        [
                            'id',
                            createColumnFilter({
                                expression: SQL.column('options', 'optionMenuId'),
                                type: SQLValueType.String,
                                nullable: false,
                            }),
                        ],
                    ]),
                ],
            ]),
        ),
    ],
    ['organization', createJoinedRelationFilter(organizationJoin, organizationFilterCompilers)],
]);
