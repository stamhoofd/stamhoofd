import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportStalledPagination } from '../../../../helpers/getNextPageRequest.js';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type {
    CountFilteredRequest,
    OrganizationRegistrationPeriod as OrganizationRegistrationPeriodStruct,
    StamhoofdFilter,
} from '@stamhoofd/structures';
import {
    assertSort,
    getSortFilter,
    LimitedFilteredRequest,
    PaginatedResponse,
} from '@stamhoofd/structures';

import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { OrganizationRegistrationPeriod } from '@stamhoofd/models';
import type { SQLFilterDefinitions, SQLSortDefinitions } from '@stamhoofd/node-sql';
import { applySQLSorter, compileToSQLFilter } from '@stamhoofd/node-sql';
import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { organizationRegistrationPeriodFilterCompilers } from '../../../../sql-filters/organization-registration-periods.js';
import { organizationRegistrationPeriodSorters } from '../../../../sql-sorters/organization-registration-periods.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<
    OrganizationRegistrationPeriodStruct[],
    LimitedFilteredRequest
>;

const filterCompilers: SQLFilterDefinitions = organizationRegistrationPeriodFilterCompilers;
const sorters: SQLSortDefinitions<OrganizationRegistrationPeriod> =
    organizationRegistrationPeriodSorters;

export class GetOrganizationRegistrationPeriodsEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/organization/registration-periods',
            {},
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static async buildQuery(q: CountFilteredRequest | LimitedFilteredRequest) {
        const organization = Context.organization;
        let scopeFilter: StamhoofdFilter | undefined = undefined;

        if (organization) {
            scopeFilter = {
                organizationId: organization.id,
            };
        }

        const query = OrganizationRegistrationPeriod.select();

        if (scopeFilter) {
            query.where(await compileToSQLFilter(scopeFilter, filterCompilers));
        }

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, filterCompilers));
        }

        if (q.search) {
            let searchFilter: StamhoofdFilter | null = null;

            searchFilter = {
                id: q.search,
            };

            if (searchFilter) {
                query.where(await compileToSQLFilter(searchFilter, filterCompilers));
            }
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

    static async buildData(requestQuery: LimitedFilteredRequest) {
        const query = await GetOrganizationRegistrationPeriodsEndpoint.buildQuery(requestQuery);
        const organizationRegistrationPeriods = await query.fetch();

        let next: LimitedFilteredRequest | undefined;

        if (organizationRegistrationPeriods.length >= requestQuery.limit) {
            const lastObject =
                organizationRegistrationPeriods[organizationRegistrationPeriods.length - 1];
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
                    body: 'Pagination did not advance while listing organization registration periods',
                });
                next = undefined;
            }
        }

        return new PaginatedResponse<
            OrganizationRegistrationPeriodStruct[],
            LimitedFilteredRequest
        >({
            results: await AuthenticatedStructures.organizationRegistrationPeriods(
                organizationRegistrationPeriods,
            ),
            next,
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        if (request.request.getVersion() < 371) {
            throw new SimpleError({
                code: 'client_update_required',
                statusCode: 400,
                message:
                    'Er is een noodzakelijke update beschikbaar. Herlaad de pagina en wis indien nodig de cache van jouw browser.',
                human: $t('%G8'),
            });
        }

        const organization = await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        if (organization) {
            if (!(await Context.auth.hasSomeAccess(organization.id))) {
                throw Context.auth.error();
            }
        } else {
            if (!Context.auth.hasPlatformFullAccess()) {
                throw Context.auth.error();
            }
        }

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

        return new Response(
            await GetOrganizationRegistrationPeriodsEndpoint.buildData(request.query),
        );
    }

    /* async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!await Context.auth.hasSomeAccess(organization.id)) {
            throw Context.auth.error();
        }

        const organizationPeriods = await OrganizationRegistrationPeriod.select().where('organizationId', organization.id).fetch();
        const periods = await RegistrationPeriod.all();

        // Sort
        periods.sort((a, b) => Sorter.byDateValue(a.startDate, b.startDate));

        return new Response(
            RegistrationPeriodList.create({
                organizationPeriods: await AuthenticatedStructures.organizationRegistrationPeriods(organizationPeriods, periods),
                periods: periods.map(p => p.getStructure()),
            }),
        );
    } */
}
