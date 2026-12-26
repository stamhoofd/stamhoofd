import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    compileToSQLFilter,
    createColumnFilter,
    createExistsFilter,
    createInSubqueryFilter,
    SQL,
    SQLCharLength,
    SQLConcat,
    SQLGreatest,
    SQLLpad,
    SQLNow,
    SQLNull,
    SQLSafeValue,
    SQLScalar,
    SQLValueType,
    SQLWhereAnd,
    SQLWhereEqual,
    SQLWhereOr,
    SQLWhereSign,
} from '@stamhoofd/node-sql';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { SetupStepType } from '@stamhoofd/structures';
import { Context } from '../helpers/Context.js';

type SQLFilterCompiler = ReturnType<typeof createExistsFilter>;

/**
 * The same value as uri.padStart(10, '0'), so numbers of different lengths sort correctly.
 * LPAD with a fixed length would cut longer uris, and then the next page skips rows.
 */
export const organizationUriPadded = new SQLLpad(
    SQL.column('organizations', 'uri'),
    new SQLGreatest(new SQLCharLength(SQL.column('organizations', 'uri')), 10),
    new SQLSafeValue('0'),
);

/**
 * Only the organization's own columns, which every user that can reach the organization may filter on.
 */
const baseOrganizationFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    [
        'id',
        createColumnFilter({
            expression: SQL.column('organizations', 'id'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'uriPadded',
        createColumnFilter({
            expression: organizationUriPadded,
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'uri',
        createColumnFilter({
            expression: SQL.column('organizations', 'uri'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'name',
        createColumnFilter({
            expression: SQL.column('organizations', 'name'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'active',
        createColumnFilter({
            expression: SQL.column('organizations', 'active'),
            type: SQLValueType.Boolean,
            nullable: false,
        }),
    ],
    [
        'createdAt',
        createColumnFilter({
            expression: SQL.column('organizations', 'createdAt'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
    [
        'street',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('organizations', 'address'), '$.value.street'),
            type: SQLValueType.JSONString,
            nullable: false,
        }),
    ],
    [
        'city',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('organizations', 'address'), '$.value.city'),
            type: SQLValueType.JSONString,
            nullable: false,
        }),
    ],
    [
        'postalCode',
        createColumnFilter({
            expression: SQL.jsonExtract(
                SQL.column('organizations', 'address'),
                '$.value.postalCode',
            ),
            type: SQLValueType.JSONString,
            nullable: false,
        }),
    ],
    [
        'country',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('organizations', 'address'), '$.value.country'),
            type: SQLValueType.JSONString,
            nullable: false,
        }),
    ],
    [
        'umbrellaOrganization',
        createColumnFilter({
            expression: SQL.jsonExtract(
                SQL.column('organizations', 'meta'),
                '$.value.umbrellaOrganization',
            ),
            type: SQLValueType.JSONString,
            nullable: true,
        }),
    ],
    [
        'type',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('organizations', 'meta'), '$.value.type'),
            type: SQLValueType.JSONString,
            nullable: false,
        }),
    ],
    [
        'tags',
        createColumnFilter({
            expression: SQL.jsonExtract(SQL.column('organizations', 'meta'), '$.value.tags'),
            type: SQLValueType.JSONArray,
            nullable: false,
        }),
    ],
]);

/**
 * Relations and configuration of an organization are only readable by platform admins, also when the
 * organization is reached through a relation of another object (member, registration, webshop, ...).
 * Platform admins limited to tags only match organizations with one of those tags, like GetOrganizationsEndpoint.
 *
 * @param level The access to the organization that is required to read the relation itself
 */
function platformOnly(
    compiler: SQLFilterCompiler,
    level: PermissionLevel = PermissionLevel.Read,
): SQLFilterCompiler {
    return (filter, parentCompiler, key) => {
        const runner = compiler(filter, parentCompiler, key);
        if (!runner) {
            return undefined;
        }

        return async (column) => {
            const tags = Context.auth.getPlatformAccessibleOrganizationTags(level);
            if (tags !== 'all' && tags.length === 0) {
                throw Context.auth.error({
                    message: `Filtering on ${key} of an organization requires platform access with level ${level}`,
                    human: $t('%Ztn'),
                });
            }

            const where = await runner(column);
            if (tags === 'all') {
                return where;
            }

            return new SQLWhereAnd([
                await compileToSQLFilter({ tags: { $in: tags } }, baseOrganizationFilterCompilers),
                where,
            ]);
        };
    };
}

const adminFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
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
]);

const organizationAdminsFilterCompiler = createExistsFilter(
    SQL.select()
        .from(SQL.table('users'))
        .where(SQL.column('users', 'organizationId'), SQL.column('organizations', 'id'))
        .where(SQL.column('users', 'permissions'), SQLWhereSign.NotEqual, new SQLNull()),
    adminFilterCompilers,
);

/**
 * Users without organization, that have permissions for one or more organizations.
 */
const platformAdminsFilterCompiler = createInSubqueryFilter(
    SQL.column('organizations', 'id'),
    SQL.select(SQL.column('adminOrganizations', 'id'))
        .from(SQL.table('users'))
        .join(
            SQL.join(
                SQL.jsonTable(
                    SQL.jsonKeys(
                        SQL.jsonExtract(
                            SQL.column('users', 'permissions'),
                            '$.value.organizationPermissions',
                        ),
                    ),
                    'adminOrganizations',
                ).addColumn('id', 'TEXT', '$'),
            ),
        )
        .where(SQL.column('users', 'organizationId'), new SQLNull())
        .where(SQL.column('users', 'permissions'), SQLWhereSign.NotEqual, new SQLNull()),
    adminFilterCompilers,
);

/**
 * The same administrators as User.getAdmins
 */
const adminsFilterCompiler: SQLFilterCompiler = (filter, parentCompiler, key) => {
    const platformAdmins = platformAdminsFilterCompiler(filter, parentCompiler, key)!;
    if (STAMHOOFD.userMode === 'platform') {
        // Only API users have an organization here. Searching those would scan all the users for every organization.
        return platformAdmins;
    }
    const organizationAdmins = organizationAdminsFilterCompiler(filter, parentCompiler, key)!;
    return async (column) =>
        new SQLWhereOr([await organizationAdmins(column), await platformAdmins(column)]);
};

export const organizationFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseOrganizationFilterCompilers,
    [
        'packages',
        platformOnly(
            createExistsFilter(
                SQL.select()
                    .from(SQL.table('stamhoofd_packages'))
                    .where(SQL.column('organizationId'), SQL.column('organizations', 'id'))
                    .where(SQL.column('validAt'), SQLWhereSign.NotEqual, new SQLNull())
                    .where(
                        new SQLWhereOr([
                            new SQLWhereEqual(
                                SQL.column('validUntil'),
                                SQLWhereSign.Equal,
                                new SQLNull(),
                            ),
                            new SQLWhereEqual(
                                SQL.column('validUntil'),
                                SQLWhereSign.Greater,
                                new SQLNow(),
                            ),
                        ]),
                    )
                    .where(
                        new SQLWhereOr([
                            new SQLWhereEqual(
                                SQL.column('removeAt'),
                                SQLWhereSign.Equal,
                                new SQLNull(),
                            ),
                            new SQLWhereEqual(
                                SQL.column('removeAt'),
                                SQLWhereSign.Greater,
                                new SQLNow(),
                            ),
                        ]),
                    ),
                new Map([
                    ...baseSQLFilterCompilers,
                    [
                        'type',
                        createColumnFilter({
                            expression: SQL.jsonExtract(SQL.column('meta'), '$.value.type'),
                            type: SQLValueType.JSONString,
                            nullable: false,
                        }),
                    ],
                ]),
            ),
        ),
    ],
    [
        'members',
        platformOnly(
            createExistsFilter(
                SQL.select()
                    .from(SQL.table('members'))
                    .join(
                        SQL.join(SQL.table('registrations')).where(
                            SQL.column('members', 'id'),
                            SQL.column('registrations', 'memberId'),
                        ),
                    )
                    .where(
                        SQL.column('registrations', 'organizationId'),
                        SQL.column('organizations', 'id'),
                    ),
                new Map([
                    ...baseSQLFilterCompilers,
                    [
                        'name',
                        createColumnFilter({
                            expression: new SQLConcat(
                                SQL.column('firstName'),
                                new SQLScalar(' '),
                                SQL.column('lastName'),
                            ),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    [
                        'firstName',
                        createColumnFilter({
                            expression: SQL.column('firstName'),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    [
                        'lastName',
                        createColumnFilter({
                            expression: SQL.column('lastName'),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    [
                        'email',
                        createColumnFilter({
                            expression: SQL.jsonExtract(SQL.column('details'), '$.value.email'),
                            type: SQLValueType.JSONString,
                            nullable: true,
                        }),
                    ],
                ]),
            ),
        ),
    ],
    ['admins', platformOnly(adminsFilterCompiler)],
    [
        'companies',
        platformOnly(
            createExistsFilter(
                /**
                 * There is a bug in MySQL 8 that is fixed in 9.3
                 * where EXISTS (select * from json_table(...)) does not work
                 * To fix this, we do a double select with join inside the select
                 * It is a bit slower, but it works for now.
                 */
                SQL.select()
                    .from('organizations', 'innerOrganizations')
                    .join(
                        SQL.join(
                            SQL.jsonTable(
                                SQL.jsonExtract(
                                    SQL.column('innerOrganizations', 'meta'),
                                    '$.value.companies',
                                ),
                                'companies',
                            )
                                .addColumn('companyNumber', 'TEXT', '$.companyNumber')
                                .addColumn('VATNumber', 'TEXT', '$.VATNumber')
                                .addColumn('name', 'TEXT', '$.name'),
                        ),
                    )
                    .where(
                        SQL.column('innerOrganizations', 'id'),
                        SQL.column('organizations', 'id'),
                    ),
                new Map([
                    ...baseSQLFilterCompilers,
                    [
                        'name',
                        createColumnFilter({
                            expression: SQL.column('companies', 'name'),
                            type: SQLValueType.String,
                            nullable: true,
                        }),
                    ],
                    [
                        'companyNumber',
                        createColumnFilter({
                            expression: SQL.column('companies', 'companyNumber'),
                            type: SQLValueType.String,
                            nullable: true,
                        }),
                    ],
                    [
                        'VATNumber',
                        createColumnFilter({
                            expression: SQL.column('companies', 'VATNumber'),
                            type: SQLValueType.String,
                            nullable: true,
                        }),
                    ],
                ]),
            ),
        ),
    ],
    [
        'documentTemplates',
        platformOnly(
            createExistsFilter(
                SQL.select()
                    .from(SQL.table('document_templates'))
                    .where(
                        SQL.column('document_templates', 'organizationId'),
                        SQL.column('organizations', 'id'),
                    ),
                new Map([
                    ...baseSQLFilterCompilers,
                    [
                        'name',
                        createColumnFilter({
                            expression: SQL.jsonExtract(
                                SQL.column('document_templates', 'settings'),
                                '$.value.name',
                            ),
                            type: SQLValueType.JSONString,
                            nullable: false,
                        }),
                    ],
                    [
                        'createdAt',
                        createColumnFilter({
                            expression: SQL.column('document_templates', 'createdAt'),
                            type: SQLValueType.Datetime,
                            nullable: false,
                        }),
                    ],
                    [
                        'type',
                        createColumnFilter({
                            expression: SQL.jsonExtract(
                                SQL.column('document_templates', 'privateSettings'),
                                '$.value.templateDefinition.type',
                            ),
                            type: SQLValueType.JSONString,
                            nullable: true,
                        }),
                    ],
                    [
                        'year',
                        createColumnFilter({
                            expression: SQL.column('document_templates', 'year'),
                            type: SQLValueType.Number,
                            nullable: false,
                        }),
                    ],
                    [
                        'status',
                        createColumnFilter({
                            expression: SQL.column('document_templates', 'status'),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    [
                        'isLocked',
                        createColumnFilter({
                            expression: SQL.column('document_templates', 'isLocked'),
                            type: SQLValueType.Boolean,
                            nullable: false,
                        }),
                    ],
                    [
                        'updatesEnabled',
                        createColumnFilter({
                            expression: SQL.column('document_templates', 'updatesEnabled'),
                            type: SQLValueType.Boolean,
                            nullable: false,
                        }),
                    ],
                    [
                        'deletedAt',
                        createColumnFilter({
                            expression: SQL.column('document_templates', 'deletedAt'),
                            type: SQLValueType.Datetime,
                            nullable: true,
                        }),
                    ],
                ]),
            ),
            // Reading document templates requires full access, see AdminPermissionChecker.canAccessDocumentTemplate
            PermissionLevel.Full,
        ),
    ],
    [
        'setupSteps',
        platformOnly(
            createExistsFilter(
                SQL.select()
                    .from(SQL.table('organization_registration_periods'))
                    .where(
                        SQL.column('organization_registration_periods', 'organizationId'),
                        SQL.column('organizations', 'id'),
                    ),
                new Map([
                    ...baseSQLFilterCompilers,
                    [
                        'periodId',
                        createColumnFilter({
                            expression: SQL.column('organization_registration_periods', 'periodId'),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                    ...Object.values(SetupStepType).map((setupStep) => {
                        return [
                            setupStep,
                            new Map([
                                ...baseSQLFilterCompilers,
                                [
                                    'reviewedAt',
                                    createColumnFilter({
                                        expression: SQL.jsonExtract(
                                            SQL.column(
                                                'organization_registration_periods',
                                                'setupSteps',
                                            ),
                                            `$.value.steps.${setupStep}.review.date`,
                                        ),
                                        type: SQLValueType.JSONString,
                                        nullable: true,
                                    }),
                                ],
                                [
                                    'complete',
                                    createColumnFilter({
                                        expression: {
                                            getSQL: () =>
                                                `case when CAST(JSON_UNQUOTE(JSON_EXTRACT(\`organization_registration_periods\`.\`setupSteps\`, "$.value.steps.${setupStep}.finishedSteps")) AS unsigned) >= CAST(JSON_UNQUOTE(JSON_EXTRACT(\`organization_registration_periods\`.\`setupSteps\`, "$.value.steps.${setupStep}.totalSteps")) AS unsigned) then 1 else 0 end`,
                                        },
                                        type: SQLValueType.Boolean,
                                        nullable: false,
                                    }),
                                ],
                            ]),
                        ] as const;
                    }),
                ]),
            ),
        ),
    ],
    [
        'recordCategoryName',
        platformOnly(
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column('organizations', 'meta'),
                    '$.value.recordsConfiguration.recordCategories[*].name',
                ),
                type: SQLValueType.JSONArray,
                nullable: true,
            }),
        ),
    ],
    // Name of a child (sub)category in any record category, at any nesting depth
    [
        'recordChildCategoryName',
        platformOnly(
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column('organizations', 'meta'),
                    '$.value.recordsConfiguration.recordCategories**.childCategories[*].name',
                ),
                type: SQLValueType.JSONArray,
                nullable: true,
            }),
        ),
    ],
    [
        'recordName',
        platformOnly(
            createColumnFilter({
                expression: SQL.jsonExtract(
                    SQL.column('organizations', 'meta'),
                    '$.value.recordsConfiguration.recordCategories**.records[*].name',
                ),
                type: SQLValueType.JSONArray,
                nullable: true,
            }),
        ),
    ],
]);
