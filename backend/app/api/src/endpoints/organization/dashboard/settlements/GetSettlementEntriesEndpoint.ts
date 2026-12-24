import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Organization, Payment } from '@stamhoofd/models';
import { ApplicationFee } from '@stamhoofd/models/models/ApplicationFee.js';
import { PaymentSettlement } from '@stamhoofd/models/models/PaymentSettlement.js';
import { SettlementCharge } from '@stamhoofd/models/models/SettlementCharge.js';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { SQLFilterDefinitions, SQLSortDefinitions } from '@stamhoofd/node-sql';
import { applySQLSorter, compileToSQLFilter, SQL } from '@stamhoofd/node-sql';
import type { PaymentGeneral } from '@stamhoofd/structures';
import { assertSort, LimitedFilteredRequest, PaginatedResponse } from '@stamhoofd/structures';
import {
    SettlementEntry,
    SettlementEntrySource,
} from '@stamhoofd/structures/settlements/SettlementDetails.js';
import { Formatter } from '@stamhoofd/utility';

import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { getNextPageRequest } from '../../../../helpers/getNextPageRequest.js';
import {
    settlementApplicationFeeFilterCompilers,
    settlementChargeFilterCompilers,
    settlementPaymentFilterCompilers,
} from '../../../../sql-filters/settlement-entries.js';
import {
    createSettlementEntrySorters,
    settlementPaymentSorters,
} from '../../../../sql-sorters/settlement-entries.js';
import { GetSettlementEndpoint } from './GetSettlementEndpoint.js';

type Params = { id: string; source: string };
type Query = LimitedFilteredRequest;
type Body = undefined;
type ResponseBody = PaginatedResponse<SettlementEntry[], LimitedFilteredRequest>;

type EntryRow = {
    id: string;
    amount: number;
    occurredAt: Date;
    description?: string;
    paidAt?: Date | null;
    paymentId?: string | null;
    payingOrganizationId?: string | null;
    payingPaymentId?: string | null;
};

const MAXIMUM_LIMIT = 100;

/**
 * The separate payments, charges or application fees behind the groups of a payout, with the payment
 * each belongs to.
 */
export class GetSettlementEntriesEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = LimitedFilteredRequest as Decoder<LimitedFilteredRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/settlements/@id/entries/@source', {
            id: String,
            source: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const source = Object.values(SettlementEntrySource).find(
            (s) => s.toString() === request.params.source,
        );

        if (!source) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'source',
                message: 'Unknown source of settlement entries',
            });
        }

        const settlement = await GetSettlementEndpoint.getSettlement(request.params.id);
        const requestQuery = request.query;

        if (requestQuery.limit < 1 || requestQuery.limit > MAXIMUM_LIMIT) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'limit',
                message: 'Limit should be between 1 and ' + MAXIMUM_LIMIT,
            });
        }

        const { table, compilers, sorters } = this.getSource(source);

        const query = SQL.select(SQL.wildcard(table))
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table(table))
            .where(SQL.column(table, 'settlementId'), settlement.id);

        if (source === SettlementEntrySource.Payments) {
            query.select(SQL.column(Payment.table, 'paidAt'));

            // Not a payment of a customer: see GetSettlementEndpoint
            query.whereNot(SQL.column(table, 'externalId'), null);
        }

        if (source !== SettlementEntrySource.ApplicationFees) {
            query.join(
                SQL.leftJoin(Payment.table).where(
                    SQL.column(Payment.table, 'id'),
                    SQL.column(table, 'paymentId'),
                ),
            );
        }

        if (requestQuery.filter) {
            query.where(await compileToSQLFilter(requestQuery.filter, compilers));
        }

        if (requestQuery.pageFilter) {
            query.where(await compileToSQLFilter(requestQuery.pageFilter, compilers));
        }

        requestQuery.sort = assertSort(requestQuery.sort, [{ key: 'id' }]);
        await applySQLSorter(query, requestQuery.sort, sorters);
        query.limit(requestQuery.limit);

        const rows = this.getRows(source, await query.fetch());

        return new Response(
            new PaginatedResponse<SettlementEntry[], LimitedFilteredRequest>({
                results: await this.getEntries(rows),
                next: getNextPageRequest(rows, requestQuery, sorters),
            }),
        );
    }

    private getSource(source: SettlementEntrySource): {
        table: string;
        compilers: SQLFilterDefinitions;
        sorters: SQLSortDefinitions<EntryRow>;
    } {
        switch (source) {
            case SettlementEntrySource.Payments:
                return {
                    table: PaymentSettlement.table,
                    compilers: settlementPaymentFilterCompilers,
                    sorters: settlementPaymentSorters,
                };
            case SettlementEntrySource.Charges:
                return {
                    table: SettlementCharge.table,
                    compilers: settlementChargeFilterCompilers,
                    sorters: createSettlementEntrySorters(SettlementCharge.table),
                };
            case SettlementEntrySource.ApplicationFees:
                return {
                    table: ApplicationFee.table,
                    compilers: settlementApplicationFeeFilterCompilers,
                    sorters: createSettlementEntrySorters(ApplicationFee.table),
                };
        }
    }

    private getRows(
        source: SettlementEntrySource,
        rows: Parameters<typeof PaymentSettlement.fromRows>[0],
    ): EntryRow[] {
        switch (source) {
            case SettlementEntrySource.Payments:
                return PaymentSettlement.fromRows(rows, PaymentSettlement.table).map(
                    ({ id, amount, occurredAt, paymentId }, index) => ({
                        id,
                        amount,
                        occurredAt,
                        paymentId,
                        paidAt: rows[index][Payment.table]['paidAt'] as Date | null,
                    }),
                );
            case SettlementEntrySource.Charges:
                return SettlementCharge.fromRows(rows, SettlementCharge.table);
            case SettlementEntrySource.ApplicationFees:
                return ApplicationFee.fromRows(rows, ApplicationFee.table);
        }
    }

    private async getEntries(rows: EntryRow[]): Promise<SettlementEntry[]> {
        const paymentIds = Formatter.uniqueArray(
            rows.map((row) => row.paymentId ?? null).filter((id) => id !== null),
        );
        const payments = await AuthenticatedStructures.paymentsGeneral(
            paymentIds.length ? await Payment.getByIDs(...paymentIds) : [],
            true,
        );
        payments.push(...(await this.getPayingPayments(rows)));
        const paymentsById = new Map(payments.map((payment) => [payment.id, payment]));

        const organizationIds = Formatter.uniqueArray(
            rows.map((row) => row.payingOrganizationId ?? null).filter((id) => id !== null),
        );
        const organizations = organizationIds.length
            ? await Organization.getByIDs(...organizationIds)
            : [];
        const namesById = new Map(organizations.map((o) => [o.id, o.name]));

        return rows.map((row) =>
            SettlementEntry.create({
                id: row.id,
                amount: row.amount,
                occurredAt: row.occurredAt,
                description: row.description,
                payment: paymentsById.get(row.paymentId ?? row.payingPaymentId ?? '') ?? null,
                payingOrganizationName: namesById.get(row.payingOrganizationId ?? '') ?? null,
            }),
        );
    }

    /**
     * The payments application fees were charged on. They belong to other organizations, outside the
     * scope of this request, so only platform admins may see them.
     */
    private async getPayingPayments(rows: EntryRow[]): Promise<PaymentGeneral[]> {
        const paymentIds = Formatter.uniqueArray(
            rows.map((row) => row.payingPaymentId ?? null).filter((id) => id !== null),
        );

        if (paymentIds.length === 0 || !Context.auth.hasPlatformFullAccess()) {
            return [];
        }

        return await AuthenticatedStructures.paymentsGeneral(
            await Payment.getByIDs(...paymentIds),
            false,
        );
    }
}
