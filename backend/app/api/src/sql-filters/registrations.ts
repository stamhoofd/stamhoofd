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
import { SQLTranslatedString } from '../helpers/SQLTranslatedString.js';
import { baseRegistrationFilterCompilers } from './base-registration-filter-compilers.js';
import { memberFilterCompilers } from './members.js';
import { organizationFilterCompilers } from './organizations.js';
import { createRecordAnswersFilter } from './record-answers.js';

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

/**
 * Defines how to filter registrations in the database from StamhoofdFilter objects
 *
 * `judicialRecordMinimumAges` is only needed to support the `member.judicialRecordStatus` key, the same way
 * `memberFilterCompilers` needs them. The registrations list resolves them.
 *
 * `checkRecordAnswersFilter` throws when the admin may not filter on the answers to a record. Without it, the
 * `recordAnswers` key is unknown.
 */
export const registrationFilterCompilers = ({
    judicialRecordMinimumAges,
    checkRecordAnswersFilter,
}: {
    judicialRecordMinimumAges?: Map<string, number>;
    checkRecordAnswersFilter?: (recordId: string) => Promise<void>;
} = {}): SQLFilterDefinitions => {
    const definitions: SQLFilterDefinitions = new Map([
        ...baseSQLFilterCompilers,
        ...baseRegistrationFilterCompilers,
        [
            'member',
            createJoinedRelationFilter(
                memberJoin,
                memberFilterCompilers(null, { judicialRecordMinimumAges }),
            ),
        ],
        [
            'group',
            createJoinedRelationFilter(
                groupJoin,
                new Map([
                    ...baseSQLFilterCompilers,
                    [
                        'id',
                        createColumnFilter({
                            expression: SQL.column('groupId'),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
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
                            expression: new SQLTranslatedString(
                                SQL.column('groups', 'settings'),
                                '$.value.name',
                            ),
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
                                SQL.jsonExtract(
                                    SQL.column('innerRegistrations', 'options'),
                                    '$.value',
                                ),
                                'options',
                            )
                                .addColumn('amount', 'INT', '$.amount')
                                .addColumn('optionId', 'TEXT', '$.option.id')
                                .addColumn('optionMenuId', 'TEXT', '$.optionMenu.id'),
                        ),
                    )
                    .where(
                        SQL.column('innerRegistrations', 'id'),
                        SQL.column('registrations', 'id'),
                    ),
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

    if (checkRecordAnswersFilter) {
        definitions.set(
            'recordAnswers',
            createRecordAnswersFilter({
                column: SQL.column(Registration.table, 'recordAnswers'),
                path: '$.value',
                checkPermission: checkRecordAnswersFilter,
            }),
        );
    }
    return definitions;
};
