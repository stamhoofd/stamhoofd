import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { Group, Member, Registration } from '@stamhoofd/models';
import type { SQLExpression, SQLSortDefinitions } from '@stamhoofd/node-sql';
import {
    SQL,
    SQLSelect,
    SQLValueType,
    applySQLSorter,
    compileToSQLFilter,
    createColumnFilter,
} from '@stamhoofd/node-sql';
import type {
    CountFilteredRequest,
    RegistrationWithMemberBlob,
    RegistrationsBlob,
    StamhoofdFilter,
    StamhoofdKeyFilter,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    FilterWrapperMarker,
    GroupStatus,
    GroupType,
    LimitedFilteredRequest,
    PaginatedResponse,
    assertSort,
    unwrapFilterRecursively,
} from '@stamhoofd/structures';

import { GroupPriceOrder } from '@stamhoofd/structures/GroupPriceOrder.js';
import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';
import { getJudicialRecordMinimumAges } from '../../../helpers/judicialRecordStatus.js';
import { LimitedFilteredRequestHelper } from '../../../helpers/LimitedFilteredRequestHelper.js';
import { StamhoofdFilterAccessHelper } from '../../../helpers/StamhoofdFilterAccessHelper.js';
import { groupJoin, registrationFilterCompilers } from '../../../sql-filters/registrations.js';
import {
    createGroupPriceOrderSorter,
    getGroupPriceOrderExpression,
    RegistrationSortData,
    registrationSorters,
} from '../../../sql-sorters/registrations.js';
import { GetMembersEndpoint } from '../members/GetMembersEndpoint.js';
import { validateGroupFilter } from '../members/helpers/validateGroupFilter.js';

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<RegistrationsBlob, LimitedFilteredRequest>;

function getGroupPriceOrder(q: CountFilteredRequest | LimitedFilteredRequest) {
    if (q instanceof LimitedFilteredRequest) {
        for (const { key } of q.sort) {
            const order = GroupPriceOrder.fromSortKey(key);
            if (order) {
                return order;
            }
        }
    }
    return null;
}

function getSorters(priceOrder: GroupPriceOrder | null): SQLSortDefinitions<RegistrationSortData> {
    if (!priceOrder) {
        return registrationSorters;
    }
    return new Map([
        ...registrationSorters,
        [priceOrder.sortKey, createGroupPriceOrderSorter(priceOrder)],
    ]);
}

function requiresSingleGroup(filter: StamhoofdFilter): boolean {
    if (Array.isArray(filter)) {
        return filter.some(requiresSingleGroup);
    }
    if (!filter || typeof filter !== 'object') {
        return false;
    }
    if (
        'groupId' in filter &&
        StamhoofdFilterAccessHelper.getGroupIdsFromFilter(filter.groupId).length === 1
    ) {
        return true;
    }
    return '$and' in filter && Array.isArray(filter.$and) && filter.$and.some(requiresSingleGroup);
}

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
                throw new Error('Missing data for model ' + Registration.table);
            }

            const g = Group.fromRow(row[Group.table]);
            if (!g) {
                throw new Error('Missing data for model ' + Group.table);
            }

            return d.setRelation(Registration.group, g);
        };

        const select = new SQLSelect(
            transformer,
            ...(columns.length === 0 ? [SQL.wildcard(), SQL.wildcard(Group.table)] : columns),
        );
        select.join(groupJoin);
        return select.from(SQL.table(Registration.table));
    }

    /**
     * Anyone who can read a group may filter its registrations on the answers to the questionnaires of that group.
     * Returns the questions of the groups the filter limits the registrations to, or none when the filter does not
     * limit them to groups or the admin cannot read one of those groups.
     */
    static async getFilterableRecordIds(filter: StamhoofdFilter): Promise<Set<string>> {
        const unwrapped = unwrapFilterRecursively(filter, { groupId: FilterWrapperMarker });
        if (!unwrapped.match || unwrapped.markerValue === undefined) {
            return new Set();
        }

        const groupIds = StamhoofdFilterAccessHelper.getGroupIdsFromFilter(unwrapped.markerValue);
        const groups = await Context.auth.getGroups(groupIds as string[]);

        for (const group of groups) {
            if (!(await Context.auth.canAccessGroup(group, PermissionLevel.Read))) {
                return new Set();
            }
        }

        return new Set(
            groups.flatMap((group) =>
                group.settings.recordCategories.flatMap((category) =>
                    category.getAllRecords().map((record) => record.id),
                ),
            ),
        );
    }

    static async buildQuery(
        q: CountFilteredRequest | LimitedFilteredRequest,
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ) {
        const organization = Context.organization;
        // Only computed once a filter uses an answer, and then only once for all questions
        let filterableRecordIds: Promise<Set<string>> | null = null;
        const filterCompilers = registrationFilterCompilers({
            judicialRecordMinimumAges: await getJudicialRecordMinimumAges(
                organization ? [organization] : [],
            ),
            checkRecordAnswersFilter: async (recordId) => {
                filterableRecordIds ??= GetRegistrationsEndpoint.getFilterableRecordIds(q.filter);
                if (!(await filterableRecordIds).has(recordId)) {
                    throw Context.auth.error({
                        message: 'No permissions to filter on record ' + recordId,
                        human: $t('%aGu'),
                    });
                }
            },
        });
        const priceOrder = getGroupPriceOrder(q);
        if (priceOrder) {
            // The filter for the next page compares with the value of the sort
            filterCompilers.set(
                priceOrder.sortKey,
                createColumnFilter({
                    expression: getGroupPriceOrderExpression(priceOrder),
                    type: SQLValueType.String,
                    nullable: false,
                }),
            );
        }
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

            if (priceOrder && !requiresSingleGroup(q.filter)) {
                throw new SimpleError({
                    code: 'invalid_sort',
                    message: 'Grouping by price requires a single group',
                    statusCode: 400,
                });
            }

            q.sort = assertSort(q.sort, [{ key: 'id' }]);
            await applySQLSorter(query, q.sort, getSorters(priceOrder));
            query.limit(q.limit);
        }

        return query;
    }

    static async buildData(
        requestQuery: LimitedFilteredRequest,
        permissionLevel = PermissionLevel.Read,
    ) {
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
                }),
            sorters: getSorters(getGroupPriceOrder(requestQuery)),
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
