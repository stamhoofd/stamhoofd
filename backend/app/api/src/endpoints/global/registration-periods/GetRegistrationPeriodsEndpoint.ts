import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportStalledPagination } from '../../../helpers/getNextPageRequest.js';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type {
    CountFilteredRequest,
    RegistrationPeriod as RegistrationPeriodStruct,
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
import { RegistrationPeriod } from '@stamhoofd/models';
import type { SQLFilterDefinitions, SQLSortDefinitions } from '@stamhoofd/node-sql';
import { applySQLSorter, compileToSQLFilter } from '@stamhoofd/node-sql';
import { Context } from '../../../helpers/Context.js';
import { registrationPeriodFilterCompilers } from '../../../sql-filters/registration-periods.js';
import { registrationPeriodSorters } from '../../../sql-sorters/registration-periods.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<RegistrationPeriodStruct[], LimitedFilteredRequest>;

const filterCompilers: SQLFilterDefinitions = registrationPeriodFilterCompilers;
const sorters: SQLSortDefinitions<RegistrationPeriod> = registrationPeriodSorters;

export class GetRegistrationPeriodsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/registration-periods', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static async buildQuery(q: CountFilteredRequest | LimitedFilteredRequest) {
        let scopeFilter: StamhoofdFilter | undefined = undefined;
        const query = RegistrationPeriod.select();

        if (STAMHOOFD.userMode === 'organization') {
            const organization = Context.organization;

            if (!organization) {
                throw new SimpleError({
                    code: 'no_organization',
                    message: 'Organization is undefined on Context',
                });
            }

            scopeFilter = {
                organizationId: organization.id,
            };
        }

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
        const query = await GetRegistrationPeriodsEndpoint.buildQuery(requestQuery);
        const registrationPeriods = await query.fetch();

        let next: LimitedFilteredRequest | undefined;

        if (registrationPeriods.length >= requestQuery.limit) {
            const lastObject = registrationPeriods[registrationPeriods.length - 1];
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
                    body: 'Pagination did not advance while listing registration periods',
                });
                next = undefined;
            }
        }

        return new PaginatedResponse<RegistrationPeriodStruct[], LimitedFilteredRequest>({
            results: registrationPeriods.map((p) => p.getStructure()),
            next,
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await Context.setUserOrganizationScope();

        if (request.request.getVersion() < 371) {
            throw new SimpleError({
                code: 'client_update_required',
                statusCode: 400,
                message:
                    'Er is een noodzakelijke update beschikbaar. Herlaad de pagina en wis indien nodig de cache van jouw browser.',
                human: $t('%G8'),
            });
        }

        const maxLimit = 100;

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

        return new Response(await GetRegistrationPeriodsEndpoint.buildData(request.query));
    }
}
