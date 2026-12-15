import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportStalledPagination } from '../../../helpers/getNextPageRequest.js';
import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { User } from '@stamhoofd/models';
import {
    SQL,
    SQLScalar,
    SQLWhereLike,
    applySQLSorter,
    compileToSQLFilter,
} from '@stamhoofd/node-sql';
import type { CountFilteredRequest, StamhoofdFilter } from '@stamhoofd/structures';
import {
    LimitedFilteredRequest,
    PaginatedResponse,
    assertSort,
    getSortFilter,
} from '@stamhoofd/structures';
import type { UserAccount } from '@stamhoofd/structures/users/UserAccount.js';

import { Context } from '../../../helpers/Context.js';
import { UserAccountService } from '../../../services/UserAccountService.js';
import { userAccountFilterCompilers } from '../../../sql-filters/user-accounts.js';
import { userAccountSorters } from '../../../sql-sorters/user-accounts.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<UserAccount[], LimitedFilteredRequest>;

const sorters = userAccountSorters;
const filterCompilers = userAccountFilterCompilers;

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

    static async buildQuery(q: CountFilteredRequest | LimitedFilteredRequest) {
        if (!Context.auth.hasPlatformFullAccess()) {
            throw Context.auth.error();
        }

        const query = SQL.select(SQL.wildcard('users'))
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table('users'))
            // The system user
            .whereNot(SQL.column('users', 'id'), '1')
            // API keys are managed by their organization
            .where(new SQLWhereLike(SQL.column('users', 'email'), new SQLScalar('%@%')));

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

        return query;
    }

    static async buildData(
        requestQuery: LimitedFilteredRequest,
    ): Promise<PaginatedResponse<UserAccount[], LimitedFilteredRequest>> {
        const query = await GetUserAccountsEndpoint.buildQuery(requestQuery);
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
                reportStalledPagination();
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Pagination did not advance while listing user accounts',
                });
                next = undefined;
            }
        }

        return new PaginatedResponse<UserAccount[], LimitedFilteredRequest>({
            results: await UserAccountService.getStructures(users),
            next,
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.authenticate();

        if (!Context.auth.hasPlatformFullAccess()) {
            throw Context.auth.error();
        }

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
