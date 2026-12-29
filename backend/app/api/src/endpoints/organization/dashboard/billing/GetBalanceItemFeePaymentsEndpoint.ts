import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Payment } from '@stamhoofd/models';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { applySQLSorter, compileToSQLFilter } from '@stamhoofd/node-sql';
import { assertSort, LimitedFilteredRequest, PaginatedResponse } from '@stamhoofd/structures';
import { BalanceItemFee } from '@stamhoofd/structures/billing/BalanceItemFees.js';
import { Formatter } from '@stamhoofd/utility';

import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { getNextPageRequest } from '../../../../helpers/getNextPageRequest.js';
import type { BalanceItemFeeRow } from '../../../../services/BalanceItemFeeService.js';
import { BalanceItemFeeService } from '../../../../services/BalanceItemFeeService.js';
import { GetBalanceItemFeesEndpoint } from './GetBalanceItemFeesEndpoint.js';

type Params = { balanceItemId: string };
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<BalanceItemFee[], LimitedFilteredRequest>;

const MAXIMUM_LIMIT = 100;

/**
 * The separate fees behind a balance item with service or transaction fees, with the payment each was
 * charged on.
 */
export class GetBalanceItemFeePaymentsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/billing/fees/@balanceItemId/payments',
            { balanceItemId: String },
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const balanceItem = await GetBalanceItemFeesEndpoint.getBalanceItem(
            request.params.balanceItemId,
        );
        const requestQuery = request.query;

        if (requestQuery.limit < 1 || requestQuery.limit > MAXIMUM_LIMIT) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit should be between 1 and ' + MAXIMUM_LIMIT,
            });
        }

        const source = await BalanceItemFeeService.getSource(balanceItem);
        if (!source) {
            return new Response(
                new PaginatedResponse<BalanceItemFee[], LimitedFilteredRequest>({ results: [] }),
            );
        }

        const compilers = BalanceItemFeeService.getFilterCompilers(source);
        const sorters = BalanceItemFeeService.getSorters(source);
        const query = BalanceItemFeeService.selectFees(source);

        for (const filter of [requestQuery.filter, requestQuery.pageFilter]) {
            if (filter) {
                query.where(await compileToSQLFilter(filter, compilers));
            }
        }

        requestQuery.sort = assertSort(requestQuery.sort, [{ key: 'id' }]);
        await applySQLSorter(query, requestQuery.sort, sorters);
        const rows = await query.limit(requestQuery.limit).fetch();

        return new Response(
            new PaginatedResponse<BalanceItemFee[], LimitedFilteredRequest>({
                results: await this.getFees(rows),
                next: getNextPageRequest(rows, requestQuery, sorters),
            }),
        );
    }

    private async getFees(rows: BalanceItemFeeRow[]): Promise<BalanceItemFee[]> {
        const paymentIds = Formatter.uniqueArray(
            rows.map((row) => row.paymentId).filter((id) => id !== null),
        );
        const payments = await AuthenticatedStructures.paymentsGeneral(
            paymentIds.length ? await Payment.getByIDs(...paymentIds) : [],
            true,
        );
        const paymentsById = new Map(payments.map((payment) => [payment.id, payment]));

        return rows.map((row) =>
            BalanceItemFee.create({
                id: row.id,
                amount: row.amount,
                occurredAt: row.occurredAt,
                payment: paymentsById.get(row.paymentId ?? '') ?? null,
            }),
        );
    }
}
