import { reportStalledPagination } from '../../../helpers/getNextPageRequest.js';
import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { DataRetentionPlannedItem, Platform, User } from '@stamhoofd/models';
import {
    SQL,
    SQLScalar,
    SQLWhereExists,
    SQLWhereLike,
    applySQLSorter,
    compileToSQLFilter,
} from '@stamhoofd/node-sql';
import type { CountFilteredRequest, StamhoofdFilter } from '@stamhoofd/structures';
import {
    DataRetentionObjectType,
    LimitedFilteredRequest,
    PaginatedResponse,
    assertSort,
    getSortFilter,
    isDataRetentionEnabled,
} from '@stamhoofd/structures';
import type { UserAccount } from '@stamhoofd/structures/users/UserAccount.js';

import { Context } from '../../../helpers/Context.js';
import { DataRetentionPlanService } from '../../../services/data-retention/DataRetentionPlanService.js';
import { UserAccountService } from '../../../services/UserAccountService.js';
import { userAccountFilterCompilers } from '../../../sql-filters/user-accounts.js';
import { userAccountSorters } from '../../../sql-sorters/user-accounts.js';

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<UserAccount[], LimitedFilteredRequest>;

const sorters = userAccountSorters;

/**
 * Administrators of an organization only see what the data retention plan shows of an account, and can only filter on that.
 */
const organizationFilterKeys = [
    'id',
    'name',
    'firstName',
    'lastName',
    'email',
    'lastActiveAt',
    'dataRetentionPlannedItems',
];
const organizationFilterCompilers: SQLFilterDefinitions = new Map(
    [...userAccountFilterCompilers].filter(
        ([key]) => key.startsWith('$') || organizationFilterKeys.includes(key),
    ),
);

export class GetUserAccountsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/admin/users', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    /**
     * Platform administrators see all accounts. Administrators with full access to an organization only see the accounts
     * in the current data retention plan of their organization, to check which accounts will be deleted.
     */
    static async getAccessScope(): Promise<SQLWhereExists | null> {
        if (Context.auth.hasPlatformFullAccess()) {
            return null;
        }
        const organization = Context.organization;
        if (!organization || !(await Context.auth.hasFullAccess(organization.id))) {
            throw Context.auth.error();
        }
        const platform = await Platform.getSharedStruct();
        if (
            !isDataRetentionEnabled({
                platformFeatureFlags: platform.config.featureFlags,
                organizationFeatureFlags: organization.privateMeta.featureFlags,
            })
        ) {
            throw Context.auth.error();
        }
        const plan = await DataRetentionPlanService.getCurrentPlan(organization.id);
        const table = DataRetentionPlannedItem.table;
        return new SQLWhereExists(
            SQL.select()
                .from(SQL.table(table))
                .where(SQL.column(table, 'planId'), plan?.id ?? null)
                .where(SQL.column(table, 'objectType'), DataRetentionObjectType.User)
                .where(SQL.column(table, 'objectId'), SQL.column('users', 'id')),
        );
    }

    /**
     * limited: the user only sees the accounts in the data retention plan of its organization, and only what the plan
     * shows of them (UserAccountService.getLimitedStructures).
     */
    static async buildQuery(q: CountFilteredRequest | LimitedFilteredRequest) {
        const scope = await GetUserAccountsEndpoint.getAccessScope();
        const limited = scope !== null;
        const filterCompilers = limited ? organizationFilterCompilers : userAccountFilterCompilers;

        const query = SQL.select(SQL.wildcard('users'))
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table('users'))
            // The system user
            .whereNot(SQL.column('users', 'id'), '1')
            // API keys are managed by their organization
            .where(new SQLWhereLike(SQL.column('users', 'email'), new SQLScalar('%@%')));

        if (scope) {
            query.where(scope);
        }

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, filterCompilers));
        }

        if (q.search) {
            const searchFilter: StamhoofdFilter = {
                $or: [
                    {
                        name: {
                            $contains: q.search,
                        },
                    },
                    {
                        email: {
                            $contains: q.search,
                        },
                    },
                ],
            };
            query.where(await compileToSQLFilter(searchFilter, filterCompilers));
        }

        if (q instanceof LimitedFilteredRequest) {
            if (q.pageFilter) {
                query.where(await compileToSQLFilter(q.pageFilter, filterCompilers));
            }

            q.sort = assertSort(q.sort, [{ key: 'id' }]);
            await applySQLSorter(query, q.sort, sorters);
            query.limit(q.limit);
        }

        return { query, limited };
    }

    static async buildData(
        requestQuery: LimitedFilteredRequest,
    ): Promise<PaginatedResponse<UserAccount[], LimitedFilteredRequest>> {
        const { query, limited } = await GetUserAccountsEndpoint.buildQuery(requestQuery);
        let data: SQLResultNamespacedRow[];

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

        const users = User.fromRows(data, 'users');

        let next: LimitedFilteredRequest | undefined;

        if (users.length >= requestQuery.limit) {
            const lastObject = users[users.length - 1];
            const nextFilter = getSortFilter(lastObject, sorters, requestQuery.sort);

            next = new LimitedFilteredRequest({
                filter: requestQuery.filter,
                pageFilter: nextFilter,
                sort: requestQuery.sort,
                limit: requestQuery.limit,
                search: requestQuery.search,
            });

            if (JSON.stringify(nextFilter) === JSON.stringify(requestQuery.pageFilter)) {
                reportStalledPagination('Pagination did not advance while listing user accounts');
                next = undefined;
            }
        }

        return new PaginatedResponse<UserAccount[], LimitedFilteredRequest>({
            results: limited
                ? UserAccountService.getLimitedStructures(users)
                : await UserAccountService.getStructures(users),
            next,
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        if (request.query.limit > 100) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be more than 100',
            });
        }

        if (request.query.limit < 1) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be less than 1',
            });
        }

        return new Response(await GetUserAccountsEndpoint.buildData(request.query));
    }
}
