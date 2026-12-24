import { SimpleError } from '@stamhoofd/common-errors';
import { Payment } from '@stamhoofd/models';
import { ApplicationFee } from '@stamhoofd/models/models/ApplicationFee.js';
import { PaymentSettlement } from '@stamhoofd/models/models/PaymentSettlement.js';
import { Settlement } from '@stamhoofd/models/models/Settlement.js';
import { SettlementCharge } from '@stamhoofd/models/models/SettlementCharge.js';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import {
    compileToSQLFilter,
    SQL,
    SQLAlias,
    SQLCount,
    SQLSelectAs,
    SQLSum,
} from '@stamhoofd/node-sql';
import type { PaymentMethod, PaymentType } from '@stamhoofd/structures';
import type { ApplicationFeeType } from '@stamhoofd/structures/settlements/ApplicationFeeType.js';
import type { SettlementChargeType } from '@stamhoofd/structures/settlements/SettlementChargeType.js';
import {
    getApplicationFeeStateFilter,
    SettlementApplicationFeeGroup,
    SettlementApplicationFeeState,
    SettlementChargeGroup,
    SettlementDetails,
    SettlementPaymentGroup,
} from '@stamhoofd/structures/settlements/SettlementDetails.js';

import { settlementApplicationFeeFilterCompilers } from '../../../../sql-filters/settlement-entries.js';
import { SettlementsExportEndpoint } from './SettlementsExportEndpoint.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = SettlementDetails;

/**
 * One stored payout with everything that is in it. A payout can hold thousands of payments and
 * charges, so those of the same type are added together in the database.
 */
export class GetSettlementEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/settlements/@id/details', {
            id: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    /**
     * The payout with this id, when the user may see it.
     */
    static async getSettlement(id: string): Promise<Settlement> {
        const { organization } = await SettlementsExportEndpoint.authenticate();

        const settlement = await Settlement.select()
            .where('id', id)
            .where('organizationId', organization.id)
            .first(false);

        if (!settlement) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Settlement not found',
                human: $t('Deze uitbetaling bestaat niet (meer)'),
                statusCode: 404,
            });
        }

        return settlement;
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const settlement = await GetSettlementEndpoint.getSettlement(request.params.id);

        return new Response(
            SettlementDetails.create({
                ...settlement,
                payments: await this.getPaymentGroups(settlement),
                charges: await this.getChargeGroups(settlement),
                applicationFees: await this.getApplicationFeeGroups(settlement),
            }),
        );
    }

    private async getPaymentGroups(settlement: Settlement): Promise<SettlementPaymentGroup[]> {
        const method = SQL.column(Payment.table, 'method');
        const type = SQL.column(Payment.table, 'type');
        const amount = SQL.column(PaymentSettlement.table, 'amount');

        const rows = await SQL.select(
            method,
            type,
            new SQLSelectAs(new SQLSum(amount), new SQLAlias('data__amount')),
            new SQLSelectAs(new SQLCount(), new SQLAlias('data__count')),
        )
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table(PaymentSettlement.table))
            .join(
                SQL.join(Payment.table).where(
                    SQL.column(Payment.table, 'id'),
                    SQL.column(PaymentSettlement.table, 'paymentId'),
                ),
            )
            .where(SQL.column(PaymentSettlement.table, 'settlementId'), settlement.id)
            // Lines without a provider transaction add up invoiced application fees, which the details
            // list one by one instead
            .whereNot(SQL.column(PaymentSettlement.table, 'externalId'), null)
            .groupBy(method, type)
            .fetch();

        return rows.map((row) =>
            SettlementPaymentGroup.create({
                method: row[Payment.table]['method'] as PaymentMethod,
                type: row[Payment.table]['type'] as PaymentType,
                amount: row['data']['amount'] as number,
                count: row['data']['count'] as number,
            }),
        );
    }

    private async getChargeGroups(settlement: Settlement): Promise<SettlementChargeGroup[]> {
        const type = SQL.column(SettlementCharge.table, 'type');
        const amount = SQL.column(SettlementCharge.table, 'amount');
        const method = SQL.column(Payment.table, 'method');

        const rows = await SQL.select(
            type,
            method,
            new SQLSelectAs(new SQLSum(amount), new SQLAlias('data__amount')),
            new SQLSelectAs(new SQLCount(), new SQLAlias('data__count')),
        )
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table(SettlementCharge.table))
            .join(
                SQL.leftJoin(Payment.table).where(
                    SQL.column(Payment.table, 'id'),
                    SQL.column(SettlementCharge.table, 'paymentId'),
                ),
            )
            .where(SQL.column(SettlementCharge.table, 'settlementId'), settlement.id)
            .groupBy(type, method)
            .fetch();

        return rows.map((row) =>
            SettlementChargeGroup.create({
                type: row[SettlementCharge.table]['type'] as SettlementChargeType,
                amount: row['data']['amount'] as number,
                method: (row[Payment.table]?.['method'] as PaymentMethod | null) ?? null,
                count: row['data']['count'] as number,
            }),
        );
    }

    private async getApplicationFeeGroups(
        settlement: Settlement,
    ): Promise<SettlementApplicationFeeGroup[]> {
        const type = SQL.column(ApplicationFee.table, 'type');
        const amount = SQL.column(ApplicationFee.table, 'amount');
        const groups: SettlementApplicationFeeGroup[] = [];

        for (const state of Object.values(SettlementApplicationFeeState)) {
            const rows = await SQL.select(
                type,
                new SQLSelectAs(new SQLSum(amount), new SQLAlias('data__amount')),
                new SQLSelectAs(new SQLCount(), new SQLAlias('data__count')),
            )
                .setMaxExecutionTime(15 * 1000)
                .from(SQL.table(ApplicationFee.table))
                .where(SQL.column(ApplicationFee.table, 'settlementId'), settlement.id)
                .where(
                    await compileToSQLFilter(
                        getApplicationFeeStateFilter(state),
                        settlementApplicationFeeFilterCompilers,
                    ),
                )
                .groupBy(type)
                .fetch();

            for (const row of rows) {
                groups.push(
                    SettlementApplicationFeeGroup.create({
                        type: row[ApplicationFee.table]['type'] as ApplicationFeeType,
                        state,
                        amount: row['data']['amount'] as number,
                        count: row['data']['count'] as number,
                    }),
                );
            }
        }

        return groups;
    }
}
