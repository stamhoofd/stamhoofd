import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { Group, Member, Registration } from '@stamhoofd/models';
import type { SQLExpression } from '@stamhoofd/node-sql';
import { SQL, SQLSelect, applySQLSorter, compileToSQLFilter } from '@stamhoofd/node-sql';
import type {
    CountFilteredRequest,
    RegistrationWithMemberBlob,
    RegistrationsBlob,
    StamhoofdFilter,
    StamhoofdKeyFilter,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    GroupStatus,
    GroupType,
    LimitedFilteredRequest,
    PaginatedResponse,
    assertSort,
} from '@stamhoofd/structures';

import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';
import { getJudicialRecordMinimumAges } from '../../../helpers/judicialRecordStatus.js';
import { LimitedFilteredRequestHelper } from '../../../helpers/LimitedFilteredRequestHelper.js';
import { groupJoin, registrationFilterCompilers } from '../../../sql-filters/registrations.js';
import { RegistrationSortData, registrationSorters } from '../../../sql-sorters/registrations.js';
import { GetMembersEndpoint } from '../members/GetMembersEndpoint.js';
import { validateGroupFilter } from '../members/helpers/validateGroupFilter.js';

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<RegistrationsBlob, LimitedFilteredRequest>;

export class GetRegistrationsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/registrations', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static selectRegistrationWithGroup(
        ...columns: (SQLExpression | string)[]
    ): SQLSelect<Registration & { group: Group }> {
        const transformer = (row: SQLResultNamespacedRow): Registration & { group: Group } => {
            const d = Registration.fromRow(row[Registration.table]);

            if (!d) {
                console.error(
                    'Could not transform row',
                    row,
                    'into model',
                    Registration.table,
                    'check if the primary key is returned in the query',
                );
                throw new Error('Missing data for model ' + Registration.table);
            }

            const g = Group.fromRow(row[Group.table]);
            if (!g) {
                console.error(
                    'Could not transform row',
                    row,
                    'into model',
                    Group.table,
                    'check if the primary key is returned in the query',
                );
                throw new Error('Missing data for model ' + Group.table);
            }

            d.rawSelectedRow = row;

            return d.setRelation(Registration.group, g);
        };

        const select = new SQLSelect(
            transformer,
            ...(columns.length === 0 ? [SQL.wildcard(), SQL.wildcard(Group.table)] : columns),
        );
        select.join(groupJoin);
        return select.from(SQL.table(Registration.table));
    }

    static async buildQuery(
        q: CountFilteredRequest | LimitedFilteredRequest,
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ) {
        const organization = Context.organization;
        const judicialRecordMinimumAges = await getJudicialRecordMinimumAges(organization ?? null);
        const filterCompilers = registrationFilterCompilers({ judicialRecordMinimumAges });
        let scopeFilter: StamhoofdFilter | undefined = undefined;

        // First do a quick validation of the groups, so that prevents the backend from having to add a scope filter
        if (
            !Context.auth.canAccessAllPlatformMembers(permissionLevel) &&
            !(await validateGroupFilter({ filter: q.filter, permissionLevel, key: null }))
        ) {
            if (!organization) {
                const tags = Context.auth.getPlatformAccessibleOrganizationTags(permissionLevel);
                if (tags !== 'all' && tags.length === 0) {
                    throw Context.auth.error();
                }

                if (tags !== 'all') {
                    // Add organization scope filter. Archived groups require full access to the organization (canAccessGroup).
                    scopeFilter = {
                        organization: {
                            $elemMatch: {
                                tags: {
                                    $in: tags,
                                },
                            },
                        },
                        group: { status: { $neq: GroupStatus.Archived } },
                    };
                }
            } else {
                // Add organization scope filter.
                // Grants that cover a whole period or the whole organization never reach archived
                // groups: canAccessGroup only allows those with full access.
                const groupStateFilter: StamhoofdKeyFilter =
                    (await Context.auth.canAccessArchivedGroups(organization.id))
                        ? {}
                        : { group: { status: { $neq: GroupStatus.Archived } } };

                if (
                    await Context.auth.canAccessAllMembersInEveryPeriod(
                        organization.id,
                        permissionLevel,
                    )
                ) {
                    scopeFilter = {
                        member: {
                            registrations: {
                                $elemMatch: {
                                    organizationId: organization.id,
                                    ...groupStateFilter,
                                },
                            },
                        },
                    };
                } else {
                    const filters: StamhoofdFilter[] = [];
                    const canAccessCurrentPeriod =
                        await Context.auth.canAccessAllMembersInCurrentPeriod(
                            organization.id,
                            permissionLevel,
                        );

                    if (canAccessCurrentPeriod) {
                        filters.push({
                            member: {
                                registrations: {
                                    $elemMatch: {
                                        organizationId: organization.id,
                                        periodId: organization.periodId,
                                        ...groupStateFilter,
                                    },
                                },
                            },
                        });
                    }

                    // Check which normal membership groups we have access to and filter on those.
                    // These are added next to the current period filter, not instead of it: a role
                    // can hold a grant on a group of a period the organization already left.
                    const groups = await Group.getAll(organization.id, null, true, [
                        GroupType.Membership,
                        GroupType.WaitingList,
                    ]);
                    Context.auth.cacheGroups(groups);
                    const groupIds: string[] = [];

                    for (const group of groups) {
                        if (canAccessCurrentPeriod && group.periodId === organization.periodId) {
                            continue;
                        }

                        if (await Context.auth.canAccessGroup(group, permissionLevel)) {
                            groupIds.push(group.id);
                        }
                    }

                    if (groupIds.length > 0) {
                        filters.push({
                            member: {
                                registrations: {
                                    $elemMatch: {
                                        groupId: {
                                            $in: groupIds,
                                        },
                                    },
                                },
                            },
                        });
                    }

                    if (filters.length === 0) {
                        throw Context.auth.error({
                            message:
                                'You must filter on a group of the organization you are trying to access',
                            human: $t('%15g'),
                        });
                    }

                    scopeFilter = filters.length === 1 ? filters[0] : { $or: filters };
                }
            }
        }

        const query = this.selectRegistrationWithGroup()
            .setMaxExecutionTime(15 * 1000)
            .where('registeredAt', '!=', null);

        if (organization && STAMHOOFD.userMode === 'organization') {
            query.where('organizationId', organization.id);
        }

        if (scopeFilter) {
            query.where(await compileToSQLFilter(scopeFilter, filterCompilers));
        }

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, filterCompilers));
        }

        const memberSearchFilter = GetMembersEndpoint.buildSearchFilter(q.search);

        if (memberSearchFilter) {
            const searchFilter: StamhoofdFilter = {
                member: {
                    $elemMatch: memberSearchFilter,
                },
            };

            query.where(await compileToSQLFilter(searchFilter, filterCompilers));
        }

        if (q instanceof LimitedFilteredRequest) {
            if (q.pageFilter) {
                query.where(await compileToSQLFilter(q.pageFilter, filterCompilers));
            }

            q.sort = assertSort(q.sort, [{ key: 'id' }]);
            await applySQLSorter(query, q.sort, registrationSorters({ judicialRecordMinimumAges }));
            query.limit(q.limit);
        }

        return query;
    }

    static async buildData(
        requestQuery: LimitedFilteredRequest,
        permissionLevel = PermissionLevel.Read,
    ) {
        const organization = Context.organization;
        const judicialRecordMinimumAges = await getJudicialRecordMinimumAges(organization ?? null);
        const query = await GetRegistrationsEndpoint.buildQuery(requestQuery, permissionLevel);
        let data: (Registration & {
            group: Group;
        })[];

        try {
            data = await query.fetch();
        } catch (error) {
            if (error.message.includes('ER_QUERY_TIMEOUT')) {
                throw new SimpleError({
                    code: 'timeout',
                    message: 'Query took too long',
                    human: $t('%Cv'),
                });
            }
            throw error;
        }

        for (const registration of data) {
            if (registration.group.settings.implicitlyAllowViewRegistrations) {
                // okay, only need to check if we can access the members (next step)
            } else {
                if (!(await Context.auth.canAccessRegistration(registration, permissionLevel))) {
                    throw Context.auth.error();
                }
            }
        }

        const members = await Member.getBlobByIds(...data.map((r) => r.memberId));

        for (const member of members) {
            if (!(await Context.auth.canAccessMember(member, permissionLevel))) {
                throw Context.auth.error();
            }
        }

        const registrationsBlob = await AuthenticatedStructures.registrationsBlob(data, members);

        // Sorters that order on a derived value read it back from the row the registration was selected with
        const rawSelectedRows = new Map(
            data.map((registration) => [registration.id, registration.rawSelectedRow]),
        );

        const next = LimitedFilteredRequestHelper.fixInfiniteLoadingLoopWithTransform<
            RegistrationWithMemberBlob,
            RegistrationSortData
        >({
            request: requestQuery,
            results: registrationsBlob.registrations,
            transformer: (registration) =>
                new RegistrationSortData({
                    registration,
                    organizations: registrationsBlob.organizations,
                    rawSelectedRow: rawSelectedRows.get(registration.id) ?? null,
                }),
            sorters: registrationSorters({ judicialRecordMinimumAges }),
        });

        return new PaginatedResponse<RegistrationsBlob, LimitedFilteredRequest>({
            results: registrationsBlob,
            next,
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        const maxLimit = Context.auth.hasSomePlatformAccess() ? 1000 : 100;

        if (request.query.limit > maxLimit) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be more than ' + maxLimit,
            });
        }

        if (request.query.limit < 1) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be less than 1',
            });
        }

        return new Response(await GetRegistrationsEndpoint.buildData(request.query));
    }
}
