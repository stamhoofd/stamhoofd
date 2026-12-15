import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportStalledPagination } from '../../../helpers/getNextPageRequest.js';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { Organization } from '@stamhoofd/models';
import { SQL, applySQLSorter, compileToSQLFilter } from '@stamhoofd/node-sql';
import type {
    CountFilteredRequest,
    Organization as OrganizationStruct,
    StamhoofdFilter,
} from '@stamhoofd/structures';
import { UnencodeablePaginatedResponse } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    LimitedFilteredRequest,
    PaginatedResponse,
    assertSort,
    getSortFilter,
} from '@stamhoofd/structures';

import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';
import { organizationFilterCompilers } from '../../../sql-filters/organizations.js';
import { organizationSorters } from '../../../sql-sorters/organizations.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<OrganizationStruct[], LimitedFilteredRequest>;

const sorters = organizationSorters;
const filterCompilers = organizationFilterCompilers;

export class GetOrganizationsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/admin/organizations', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static async buildQuery(q: CountFilteredRequest | LimitedFilteredRequest) {
        const tags = Context.auth.getPlatformAccessibleOrganizationTags(PermissionLevel.Read);
        if (tags !== 'all' && tags.length === 0) {
            throw Context.auth.error();
        }

        let scopeFilter: StamhoofdFilter | undefined = undefined;

        if (tags !== 'all') {
            // Add organization scope filter
            scopeFilter = {
                tags: {
                    $in: tags,
                },
            };
        }

        const query = SQL.select(SQL.wildcard('organizations'))
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table('organizations'));

        if (scopeFilter) {
            query.where(await compileToSQLFilter(scopeFilter, filterCompilers));
        }

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, filterCompilers));
        }

        if (q.search) {
            let searchFilter: StamhoofdFilter;

            if (q.search.includes('@')) {
                // Automatically search in the email addresses of admins instead of the organization name
                searchFilter = {
                    $or: [
                        {
                            name: {
                                $contains: q.search,
                            },
                        },
                        {
                            uri: q.search,
                        },
                        {
                            admins: {
                                $elemMatch: {
                                    email: {
                                        $contains: q.search,
                                    },
                                },
                            },
                        },
                    ],
                };
            } else {
                searchFilter = {
                    $or: [
                        {
                            name: {
                                $contains: q.search,
                            },
                        },
                        {
                            uri: q.search,
                        },
                    ],
                };
            }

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

        // console.log('GetOrganizationsEndpoint query', query.getSQL());

        return query;
    }

    static async buildModels(
        requestQuery: LimitedFilteredRequest,
    ): Promise<UnencodeablePaginatedResponse<Organization[], LimitedFilteredRequest>> {
        const maxLimit = Context.auth.hasSomePlatformAccess() ? 1000 : 100;

        if (requestQuery.limit > maxLimit) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be more than ' + maxLimit,
            });
        }

        if (requestQuery.limit < 1) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be less than 1',
            });
        }

        const query = await GetOrganizationsEndpoint.buildQuery(requestQuery);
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

        const organizations = Organization.fromRows(data, 'organizations');

        let next: LimitedFilteredRequest | undefined;

        if (organizations.length >= requestQuery.limit) {
            const lastObject = organizations[organizations.length - 1];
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
                    body: 'Pagination did not advance while listing organizations',
                });
                next = undefined;
            }
        }

        return new UnencodeablePaginatedResponse<Organization[], LimitedFilteredRequest>({
            results: organizations,
            next,
        });
    }

    static async buildData(
        requestQuery: LimitedFilteredRequest,
    ): Promise<PaginatedResponse<OrganizationStruct[], LimitedFilteredRequest>> {
        const { results, next } = await this.buildModels(requestQuery);

        return new PaginatedResponse<OrganizationStruct[], LimitedFilteredRequest>({
            results: await AuthenticatedStructures.organizations(results),
            next,
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.authenticate();

        const paginatedResponse = await GetOrganizationsEndpoint.buildData(request.query);

        return new Response(paginatedResponse);
    }
}
