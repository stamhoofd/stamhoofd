import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Settlement } from '@stamhoofd/models/models/Settlement.js';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { applySQLSorter, compileToSQLFilter, SQL } from '@stamhoofd/node-sql';
import type { CountFilteredRequest } from '@stamhoofd/structures';
import { assertSort, LimitedFilteredRequest, PaginatedResponse } from '@stamhoofd/structures';
import { Settlement as SettlementStruct } from '@stamhoofd/structures/settlements/Settlement.js';

import { getNextPageRequest } from '../../../../helpers/getNextPageRequest.js';
import { settlementFilterCompilers } from '../../../../sql-filters/settlements.js';
import { settlementSorters } from '../../../../sql-sorters/settlements.js';
import { SettlementsExportEndpoint } from './SettlementsExportEndpoint.js';

type Params = Record<string, never>;
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<SettlementStruct[], LimitedFilteredRequest>;

const filterCompilers = settlementFilterCompilers;
const sorters = settlementSorters;

const MAXIMUM_LIMIT = 100;

/**
 * Lists the stored payouts of the organization in context, for its finance admins.
 */
export class GetSettlementsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/settlements', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static async buildQuery(q: CountFilteredRequest | LimitedFilteredRequest) {
        const { organization } = await SettlementsExportEndpoint.checkAccess();

        const query = SQL.select()
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table(Settlement.table))
            .where(await compileToSQLFilter({ organizationId: organization.id }, filterCompilers));

        if (q.filter) {
            query.where(await compileToSQLFilter(q.filter, filterCompilers));
        }

        if (q.search) {
            query.where(
                await compileToSQLFilter({ reference: { $contains: q.search } }, filterCompilers),
            );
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
    ): Promise<PaginatedResponse<SettlementStruct[], LimitedFilteredRequest>> {
        const query = await GetSettlementsEndpoint.buildQuery(requestQuery);
        const settlements = Settlement.fromRows(await query.fetch(), Settlement.table);

        return new PaginatedResponse<SettlementStruct[], LimitedFilteredRequest>({
            results: settlements.map((settlement) => SettlementStruct.create(settlement)),
            next: getNextPageRequest(settlements, requestQuery, sorters),
        });
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        await SettlementsExportEndpoint.authenticate();
        const requestQuery = request.query;

        if (requestQuery.limit > MAXIMUM_LIMIT) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be more than ' + MAXIMUM_LIMIT,
            });
        }

        if (requestQuery.limit < 1) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit can not be less than 1',
            });
        }

        return new Response(await GetSettlementsEndpoint.buildData(requestQuery));
    }
}
