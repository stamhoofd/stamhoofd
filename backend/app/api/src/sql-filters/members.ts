import { SimpleError } from '@stamhoofd/common-errors';
import { Email, Member, MemberUser } from '@stamhoofd/models';
import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createExistsFilter,
    createJoinedRelationFilter,
    createWildcardColumnFilter,
    SQL,
    SQLAge,
    SQLCast,
    SQLCoalesce,
    SQLConcat,
    SQLIfNull,
    SQLJsonExtract,
    SQLNullIf,
    SQLScalar,
    SQLValueType,
    SQLYear,
} from '@stamhoofd/node-sql';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { Context } from '../helpers/Context.js';
import { baseRegistrationFilterCompilers } from './base-registration-filter-compilers.js';
import { organizationFilterCompilers } from './organizations.js';
import { userFilterCompilers } from './users.js';
import { memberCachedBalanceJoinForOrganization } from '../helpers/outstandingBalanceJoin.js';
import {
    judicialRecordEmailedAtExpression,
    judicialRecordReviewedAtExpression,
} from '../helpers/judicialRecordEmails.js';
import { judicialRecordStatusExpression } from '../helpers/judicialRecordStatus.js';

const membersTable = SQL.table(Member.table);

/**
 * Defines how to filter members in the database from StamhoofdFilter objects
 *
 * `judicialRecordMinimumAges` is only needed to support the `judicialRecordStatus` key. The member list resolves them;
 * nested member filters of other lists leave them out, so the derived status is `NotRequired` there.
 */
export const memberFilterCompilers = (
    organizationId: string | null = null,
    { judicialRecordMinimumAges }: { judicialRecordMinimumAges?: Map<string, number> } = {},
): SQLFilterDefinitions => {
    const filters: SQLFilterDefinitions = new Map([
        ...baseSQLFilterCompilers,
        [
            'id',
            createColumnFilter({
                expression: SQL.column(membersTable, 'id'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'memberNumber',
            createColumnFilter({
                expression: SQL.column(membersTable, 'memberNumber'),
                type: SQLValueType.String,
                nullable: true,
            }),
        ],
        [
            'firstName',
            createColumnFilter({
                expression: SQL.column(membersTable, 'firstName'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'lastName',
            createColumnFilter({
                expression: SQL.column(membersTable, 'lastName'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'name',
            createColumnFilter({
                expression: new SQLConcat(
                    SQL.column(membersTable, 'firstName'),
                    new SQLScalar(' '),
                    SQL.column(membersTable, 'lastName'),
                ),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'age',
            createColumnFilter({
                expression: new SQLAge(SQL.column(membersTable, 'birthDay')),
                type: SQLValueType.Number,
                nullable: true,
            }),
        ],
        [
            'birthYear',
            createColumnFilter({
                // Same rule as MemberDetails.trackedBirthYear: the tracking year (volgjaar) when it is set, where 0 counts as not set
                expression: new SQLCoalesce(
                    new SQLNullIf(
                        SQL.jsonValue(
                            SQL.column(membersTable, 'details'),
                            '$.value.trackingYear',
                            'SIGNED',
                        ),
                        new SQLScalar(0),
                    ),
                    new SQLYear(SQL.column(membersTable, 'birthDay')),
                ),
                type: SQLValueType.Number,
                nullable: true,
            }),
        ],
        [
            'gender',
            createColumnFilter({
                expression: SQL.jsonExtract(SQL.column(membersTable, 'details'), '$.value.gender'),
                type: SQLValueType.JSONString,
                nullable: false,
            }),
        ],
        [
            'language',
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column(membersTable, 'details'),
                    '$.value.language',
                ),
                type: SQLValueType.JSONString,
                nullable: true,
            }),
        ],
        [
            'birthDay',
            createColumnFilter({
                // todo: check normalization of date
                expression: SQL.column(membersTable, 'birthDay'),
                type: SQLValueType.Datetime,
                nullable: true,
            }),
        ],
        [
            'createdAt',
            createColumnFilter({
                expression: SQL.column(membersTable, 'createdAt'),
                type: SQLValueType.Datetime,
                nullable: false,
            }),
        ],
        [
            'lastRegisteredAt',
            createColumnFilter({
                expression: SQL.column(membersTable, 'lastRegisteredAt'),
                type: SQLValueType.Datetime,
                nullable: true,
            }),
        ],
        [
            'organizationName',
            createColumnFilter({
                expression: SQL.column('organizations', 'name'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'details.uitpasNumberDetails.socialTariff.status',
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column(membersTable, 'details'),
                    '$.value.uitpasNumberDetails.socialTariff.status',
                ),
                type: SQLValueType.JSONString,
                nullable: true,
                checkPermission: async () => {
                    await throwIfNoFinancialReadAccess();
                },
            }),
        ],
        [
            'details.requiresFinancialSupport',
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column(membersTable, 'details'),
                    '$.value.requiresFinancialSupport.value',
                ),
                type: SQLValueType.JSONBoolean,
                nullable: true,
                checkPermission: async () => {
                    await throwIfNoFinancialReadAccess();
                },
            }),
        ],
        [
            'details.dataPermissions',
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column(membersTable, 'details'),
                    '$.value.dataPermissions.value',
                ),
                type: SQLValueType.JSONBoolean,
                nullable: true,
            }),
        ],
        [
            'details.nationalRegisterNumber',
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column(membersTable, 'details'),
                    '$.value.nationalRegisterNumber',
                ),
                type: SQLValueType.JSONString,
                nullable: true,
                checkPermission: async () => {
                    await throwIfNoNRNReadAccess();
                },
            }),
        ],
        [
            'email',
            createColumnFilter({
                expression: SQL.jsonExtract(SQL.column(membersTable, 'details'), '$.value.email'),
                type: SQLValueType.JSONString,
                nullable: true,
            }),
        ],
        [
            'parentEmail',
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column(membersTable, 'details'),
                    '$.value.parents[*].email',
                ),
                type: SQLValueType.JSONArray,
                nullable: true,
            }),
        ],
        [
            'details.emergencyContacts.length',
            createColumnFilter({
                expression: SQL.jsonLength(
                    SQL.column(membersTable, 'details'),
                    '$.value.emergencyContacts',
                ),
                type: SQLValueType.Number,
                nullable: false,
            }),
        ],
        [
            'details.parents.length',
            createColumnFilter({
                expression: SQL.jsonLength(SQL.column(membersTable, 'details'), '$.value.parents'),
                type: SQLValueType.Number,
                nullable: false,
            }),
        ],
        [
            'details.parents[0]',
            new Map([
                ...baseSQLFilterCompilers,
                [
                    'name',
                    createColumnFilter({
                        expression: new SQLCast(
                            new SQLConcat(
                                SQL.jsonUnquotedValue(
                                    SQL.column(membersTable, 'details'),
                                    '$.value.parents[0].firstName',
                                ),
                                new SQLScalar(' '),
                                SQL.jsonUnquotedValue(
                                    SQL.column(membersTable, 'details'),
                                    '$.value.parents[0].lastName',
                                ),
                            ),
                            'CHAR',
                        ),
                        type: SQLValueType.String,
                        nullable: true,
                    }),
                ],
            ]),
        ],
        [
            'details.parents[1]',
            new Map([
                ...baseSQLFilterCompilers,
                [
                    'name',
                    createColumnFilter({
                        expression: new SQLCast(
                            new SQLConcat(
                                SQL.jsonUnquotedValue(
                                    SQL.column(membersTable, 'details'),
                                    '$.value.parents[1].firstName',
                                ),
                                new SQLScalar(' '),
                                SQL.jsonUnquotedValue(
                                    SQL.column(membersTable, 'details'),
                                    '$.value.parents[1].lastName',
                                ),
                            ),
                            'CHAR',
                        ),
                        type: SQLValueType.String,
                        nullable: true,
                    }),
                ],
            ]),
        ],
        [
            'unverifiedEmail',
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column(membersTable, 'details'),
                    '$.value.unverifiedEmails',
                ),
                type: SQLValueType.JSONArray,
                nullable: true,
            }),
        ],
        [
            'phone',
            createColumnFilter({
                expression: SQL.jsonExtract(SQL.column(membersTable, 'details'), '$.value.phone'),
                type: SQLValueType.JSONString,
                nullable: true,
            }),
        ],
        [
            'details.address',
            new Map([
                ...baseSQLFilterCompilers,
                [
                    'city',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column(membersTable, 'details'),
                            '$.value.address.city',
                        ),
                        type: SQLValueType.JSONString,
                        nullable: true,
                    }),
                ],
                [
                    'postalCode',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column(membersTable, 'details'),
                            '$.value.address.postalCode',
                        ),
                        type: SQLValueType.JSONString,
                        nullable: true,
                    }),
                ],
                [
                    'street',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column(membersTable, 'details'),
                            '$.value.address.street',
                        ),
                        type: SQLValueType.JSONString,
                        nullable: true,
                    }),
                ],
                [
                    'number',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column(membersTable, 'details'),
                            '$.value.address.number',
                        ),
                        type: SQLValueType.JSONString,
                        nullable: true,
                    }),
                ],
                // for checking if the address is null
                [
                    'value',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column(membersTable, 'details'),
                            '$.value.address',
                        ),
                        type: SQLValueType.JSONObject,
                        nullable: true,
                    }),
                ],
            ]),
        ],
        [
            'details.parents[*].address',
            new Map([
                ...baseSQLFilterCompilers,
                [
                    'city',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column(membersTable, 'details'),
                            '$.value.parents[*].address.city',
                        ),
                        type: SQLValueType.JSONArray,
                        nullable: true,
                    }),
                ],
                [
                    'postalCode',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column(membersTable, 'details'),
                            '$.value.parents[*].address.postalCode',
                        ),
                        type: SQLValueType.JSONArray,
                        nullable: true,
                    }),
                ],
                [
                    'street',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column(membersTable, 'details'),
                            '$.value.parents[*].address.street',
                        ),
                        type: SQLValueType.JSONArray,
                        nullable: true,
                    }),
                ],
                [
                    'number',
                    createColumnFilter({
                        expression: SQL.jsonExtract(
                            SQL.column(membersTable, 'details'),
                            '$.value.parents[*].address.number',
                        ),
                        type: SQLValueType.JSONArray,
                        nullable: true,
                    }),
                ],
            ]),
        ],
        [
            'parentPhone',
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column(membersTable, 'details'),
                    '$.value.parents[*].phone',
                ),
                type: SQLValueType.JSONArray,
                nullable: true,
            }),
        ],
        [
            'unverifiedPhone',
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column(membersTable, 'details'),
                    '$.value.unverifiedPhones',
                ),
                type: SQLValueType.JSONArray,
                nullable: true,
            }),
        ],
        [
            'registrations',
            createExistsFilter(
                SQL.select()
                    .from(SQL.table('registrations'))
                    .join(
                        SQL.join(SQL.table('groups')).where(
                            SQL.column('groups', 'id'),
                            SQL.column('registrations', 'groupId'),
                        ),
                    )
                    .where(SQL.column('memberId'), SQL.column('members', 'id'))
                    .whereNot(SQL.column('registeredAt'), null)
                    .where(SQL.column('deactivatedAt'), null)
                    .where(SQL.column('groups', 'deletedAt'), null),
                new Map([
                    ...baseRegistrationFilterCompilers,
                    // Override the registration periodId - can be outdated - and always use the group periodId
                    [
                        'periodId',
                        createColumnFilter({
                            expression: SQL.column('registrations', 'periodId'),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                ]),
            ),
        ],
        [
            'responsibilities',
            createExistsFilter(
                SQL.select()
                    .from(SQL.table('member_responsibility_records'))
                    .join(
                        SQL.leftJoin(SQL.table('groups')).where(
                            SQL.column('groups', 'id'),
                            SQL.column('member_responsibility_records', 'groupId'),
                        ),
                    )
                    .join(
                        SQL.leftJoin(SQL.table('organizations')).where(
                            SQL.column('organizations', 'id'),
                            SQL.column('member_responsibility_records', 'organizationId'),
                        ),
                    )
                    .where(SQL.column('memberId'), SQL.column('members', 'id')),
                new Map([
                    ...baseSQLFilterCompilers,
                    // Alias for responsibilityId
                    [
                        'id',
                        createColumnFilter({
                            expression: SQL.column(
                                'member_responsibility_records',
                                'responsibilityId',
                            ),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    [
                        'responsibilityId',
                        createColumnFilter({
                            expression: SQL.column(
                                'member_responsibility_records',
                                'responsibilityId',
                            ),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    [
                        'organizationId',
                        createColumnFilter({
                            expression: SQL.column(
                                'member_responsibility_records',
                                'organizationId',
                            ),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    [
                        'startDate',
                        createColumnFilter({
                            expression: SQL.column('member_responsibility_records', 'startDate'),
                            type: SQLValueType.Datetime,
                            nullable: false,
                        }),
                    ],
                    [
                        'endDate',
                        createColumnFilter({
                            expression: SQL.column('member_responsibility_records', 'endDate'),
                            type: SQLValueType.Datetime,
                            nullable: true,
                        }),
                    ],
                    [
                        'group',
                        new Map([
                            ...baseSQLFilterCompilers,
                            [
                                'id',
                                createColumnFilter({
                                    expression: SQL.column('groups', 'id'),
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
                        ]),
                    ],
                    ['organization', organizationFilterCompilers],
                ]),
            ),
        ],
        [
            'platformMemberships',
            createExistsFilter(
                SQL.select()
                    .from(SQL.table('member_platform_memberships'))
                    .where(SQL.column('memberId'), SQL.column('members', 'id'))
                    .where(SQL.column('deletedAt'), null),
                new Map([
                    ...baseSQLFilterCompilers,
                    [
                        'id',
                        createColumnFilter({
                            expression: SQL.column('member_platform_memberships', 'id'),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    [
                        'membershipTypeId',
                        createColumnFilter({
                            expression: SQL.column(
                                'member_platform_memberships',
                                'membershipTypeId',
                            ),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    [
                        'organizationId',
                        createColumnFilter({
                            expression: SQL.column('member_platform_memberships', 'organizationId'),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    [
                        'periodId',
                        createColumnFilter({
                            expression: SQL.column('member_platform_memberships', 'periodId'),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    [
                        'price',
                        createColumnFilter({
                            expression: SQL.column('member_platform_memberships', 'price'),
                            type: SQLValueType.Number,
                            nullable: false,
                            checkPermission: async () => {
                                await throwIfNoFinancialReadAccess();
                            },
                        }),
                    ],
                    [
                        'priceWithoutDiscount',
                        createColumnFilter({
                            expression: SQL.column(
                                'member_platform_memberships',
                                'priceWithoutDiscount',
                            ),
                            type: SQLValueType.Number,
                            nullable: false,
                            checkPermission: async () => {
                                await throwIfNoFinancialReadAccess();
                            },
                        }),
                    ],
                    [
                        'startDate',
                        createColumnFilter({
                            expression: SQL.column('member_platform_memberships', 'startDate'),
                            type: SQLValueType.Datetime,
                            nullable: false,
                        }),
                    ],
                    [
                        'endDate',
                        createColumnFilter({
                            expression: SQL.column('member_platform_memberships', 'endDate'),
                            type: SQLValueType.Datetime,
                            nullable: false,
                        }),
                    ],
                    [
                        'expireDate',
                        createColumnFilter({
                            expression: SQL.column('member_platform_memberships', 'expireDate'),
                            type: SQLValueType.Datetime,
                            nullable: true,
                        }),
                    ],
                    [
                        'trialUntil',
                        createColumnFilter({
                            expression: SQL.column('member_platform_memberships', 'trialUntil'),
                            type: SQLValueType.Datetime,
                            nullable: true,
                        }),
                    ],
                    [
                        'locked',
                        createColumnFilter({
                            expression: SQL.column('member_platform_memberships', 'locked'),
                            type: SQLValueType.Boolean,
                            nullable: false,
                        }),
                    ],
                    [
                        'balanceItemId',
                        createColumnFilter({
                            expression: SQL.column('member_platform_memberships', 'balanceItemId'),
                            type: SQLValueType.String,
                            nullable: true,
                        }),
                    ],
                    [
                        'generated',
                        createColumnFilter({
                            expression: SQL.column('member_platform_memberships', 'generated'),
                            type: SQLValueType.Boolean,
                            nullable: false,
                        }),
                    ],
                ]),
            ),
        ],
        [
            'organizations',
            createExistsFilter(
                SQL.select()
                    .from(SQL.table('registrations'))
                    .join(
                        SQL.join(SQL.table('groups')).where(
                            SQL.column('groups', 'id'),
                            SQL.column('registrations', 'groupId'),
                        ),
                    )
                    .join(
                        SQL.join(SQL.table('organizations')).where(
                            SQL.column('organizations', 'id'),
                            SQL.column('registrations', 'organizationId'),
                        ),
                    )
                    .where(SQL.column('memberId'), SQL.column('members', 'id'))
                    .whereNot(SQL.column('registeredAt'), null)
                    .where(SQL.column('groups', 'deletedAt'), null),
                organizationFilterCompilers,
            ),
        ],
        [
            'emails',
            createExistsFilter(
                SQL.select()
                    .from(SQL.table('email_recipients'))
                    .where(SQL.column('memberId'), SQL.column('members', 'id')),
                new Map([
                    ...baseSQLFilterCompilers,
                    [
                        'id',
                        createColumnFilter({
                            expression: SQL.column('emailId'),
                            type: SQLValueType.String,
                            nullable: false,
                            checkPermission: async (filter) => {
                                if (typeof filter !== 'string') {
                                    throw new SimpleError({
                                        code: 'invalid_filter',
                                        message: 'This filter structure is not supported here.',
                                    });
                                }
                                const id = filter;
                                const email = await Email.getByID(id);
                                if (!email) {
                                    throw new SimpleError({
                                        code: 'not_found',
                                        message: 'This email does not exist.',
                                        human: $t('%1E5'),
                                        statusCode: 404,
                                    });
                                }
                                if (!(await Context.auth.canAccessEmail(email))) {
                                    throw Context.auth.error({
                                        message: 'No permissions to access this email.',
                                        human: $t('%1E6'),
                                    });
                                }
                            },
                        }),
                    ],
                ]),
            ),
        ],
        [
            'details',
            new Map([
                ...baseSQLFilterCompilers,
                [
                    'recordAnswers',
                    createWildcardColumnFilter(
                        (key: string) => ({
                            expression: SQL.jsonExtract(
                                SQL.column('details'),
                                `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}`,
                                true,
                            ),
                            type: SQLValueType.JSONObject,
                            nullable: true,
                        }),
                        (key: string) =>
                            new Map([
                                ...baseSQLFilterCompilers,
                                [
                                    'selected',
                                    createColumnFilter({
                                        expression: SQL.jsonExtract(
                                            SQL.column('details'),
                                            `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}.selected`,
                                            true,
                                        ),
                                        type: SQLValueType.JSONBoolean,
                                        nullable: true,
                                    }),
                                ],
                                [
                                    'selectedChoice',
                                    new Map([
                                        ...baseSQLFilterCompilers,
                                        [
                                            'id',
                                            createColumnFilter({
                                                expression: SQL.jsonExtract(
                                                    SQL.column('details'),
                                                    `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}.selectedChoice.id`,
                                                    true,
                                                ),
                                                type: SQLValueType.JSONString,
                                                nullable: true,
                                            }),
                                        ],
                                    ]),
                                ],
                                [
                                    'selectedChoices',
                                    new Map([
                                        ...baseSQLFilterCompilers,
                                        [
                                            'id',
                                            createColumnFilter({
                                                expression: SQL.jsonExtract(
                                                    SQL.column('details'),
                                                    `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}.selectedChoices[*].id`,
                                                    true,
                                                ),
                                                type: SQLValueType.JSONArray,
                                                nullable: true,
                                            }),
                                        ],
                                    ]),
                                ],
                                [
                                    'value',
                                    createColumnFilter({
                                        expression: SQL.jsonExtract(
                                            SQL.column('details'),
                                            `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}.value`,
                                            true,
                                        ),
                                        type: SQLValueType.JSONScalar, // Can be string, number or boolean
                                        nullable: true,
                                    }),
                                ],
                                [
                                    'dateValue',
                                    createColumnFilter({
                                        expression: SQL.jsonExtract(
                                            SQL.column('details'),
                                            `$.value.recordAnswers.${SQLJsonExtract.escapePathComponent(key)}.dateValue`,
                                            true,
                                        ),
                                        type: SQLValueType.JSONDate,
                                        nullable: true,
                                    }),
                                ],
                            ]),
                        {
                            checkPermission: async (key: string) => {
                                const result = await Context.auth.canFilterMembersOnRecordId(key);
                                if (!result.canAccess) {
                                    throw new SimpleError({
                                        code: 'permission_denied',
                                        message: 'No permissions to filter on record ' + key,
                                        human: result.record
                                            ? $t('%1Bc', { recordName: result.record.name })
                                            : $t('%Zg6'),
                                        statusCode: 400,
                                    });
                                }
                            },
                        },
                    ),
                ],
            ]),
        ],
        [
            'users',
            createExistsFilter(
                SQL.select()
                    .from(SQL.table('users'))
                    .join(
                        SQL.innerJoin(MemberUser.table).where(
                            SQL.parentColumn('id'),
                            SQL.column('usersId'),
                        ),
                    )
                    .where(SQL.column(MemberUser.table, 'membersId'), SQL.column('members', 'id')),
                userFilterCompilers,
            ),
        ],
    ]);

    filters.set(
        'judicialRecordStatus',
        createColumnFilter({
            expression: judicialRecordStatusExpression(
                judicialRecordMinimumAges ?? new Map<string, number>(),
            ),
            type: SQLValueType.String,
            checkPermission: throwIfNoJudicialRecordStatusAccess,
        }),
    );

    filters.set(
        'judicialRecordReviewedAt',
        createColumnFilter({
            expression: judicialRecordReviewedAtExpression(),
            type: SQLValueType.Datetime,
            nullable: true,
            checkPermission: throwIfNoJudicialRecordStatusAccess,
        }),
    );

    filters.set(
        'judicialRecordEmailedAt',
        createColumnFilter({
            expression: judicialRecordEmailedAtExpression(),
            type: SQLValueType.Datetime,
            nullable: true,
            checkPermission: throwIfNoJudicialRecordStatusAccess,
        }),
    );

    if (organizationId) {
        filters.set(
            'memberCachedBalance',
            createJoinedRelationFilter(
                memberCachedBalanceJoinForOrganization(organizationId),
                new Map([
                    ...baseSQLFilterCompilers,
                    [
                        'amountOpen',
                        createColumnFilter({
                            expression: new SQLIfNull(
                                SQL.column('memberCachedBalance', 'amountOpen'),
                                0,
                            ),
                            type: SQLValueType.Number,
                            nullable: false,
                            checkPermission: throwIfNoFinancialReadAccess,
                        }),
                    ],
                ]),
            ),
        );
    }

    return filters;
};

export async function throwIfNoFinancialReadAccess() {
    const organization = Context.organization;
    if (!organization) {
        if (!Context.auth.hasPlatformFullAccess()) {
            throw new SimpleError({
                code: 'permission_denied',
                message: 'No permissions to filter or sort on financial data.',
                human: $t('%ZxQ'),
                statusCode: 400,
            });
        }
        return;
    }

    const permissions = await Context.auth.getOrganizationPermissions(organization);

    if (!permissions || !permissions.hasAccessRight(AccessRight.MemberReadFinancialData)) {
        throw new SimpleError({
            code: 'permission_denied',
            message: 'No permissions to filter or sort on financial data (organization scope).',
            human: $t('%ZxQ'),
            statusCode: 400,
        });
    }
}

/** Filtering on the status reveals it for every member in the result, so it asks the same right as reading it. */
async function throwIfNoJudicialRecordStatusAccess() {
    if (!Context.auth.hasJudicialRecordStatusScopeAccess()) {
        throw new SimpleError({
            code: 'permission_denied',
            message: 'No permissions to filter on the judicial record status.',
            human: $t('%aCw'),
            statusCode: 400,
        });
    }
}

async function throwIfNoNRNReadAccess() {
    const organization = Context.organization;
    if (!organization) {
        if (!Context.auth.hasPlatformFullAccess()) {
            throw new SimpleError({
                code: 'permission_denied',
                message: 'No permissions for national registration number support filter.',
                human: $t('%G2'),
                statusCode: 400,
            });
        }
        return;
    }

    const permissions = await Context.auth.getOrganizationPermissions(organization);
    if (!permissions || !permissions?.hasAccessRight(AccessRight.MemberManageNRN)) {
        throw new SimpleError({
            code: 'permission_denied',
            message:
                'No permissions for national registration number support filter (organization scope).',
            human: $t('%G2'),
            statusCode: 400,
        });
    }
}
