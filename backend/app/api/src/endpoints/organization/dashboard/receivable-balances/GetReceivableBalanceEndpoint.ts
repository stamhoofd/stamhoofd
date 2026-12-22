import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import {
    DetailedReceivableBalance,
    PaymentStatus,
    ReceivableBalanceType,
} from '@stamhoofd/structures';

import {
    BalanceItem,
    BalanceItemPayment,
    CachedBalance,
    Invoice,
    InvoicedBalanceItem,
    Payment,
} from '@stamhoofd/models';
import { Context } from '../../../../helpers/Context.js';
import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { loadProviderPaymentIds } from '../../../../helpers/loadProviderPaymentIds.js';
import type { SQLWhere } from '@stamhoofd/node-sql';
import { SQL } from '@stamhoofd/node-sql';
import { ReceivableBalanceService } from '../../../../services/ReceivableBalanceService.js';
import { Sorter } from '@stamhoofd/utility';

type Params = { id: string; type: ReceivableBalanceType };
type Query = undefined;
type ResponseBody = DetailedReceivableBalance;
type Body = undefined;

export class GetReceivableBalanceEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/receivable-balances/@type/@id', {
            type: String,
            id: String,
        });

        if (
            params &&
            Object.values(ReceivableBalanceType).includes(
                params.type as unknown as ReceivableBalanceType,
            )
        ) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        const balances = await CachedBalance.getForObjects(
            [request.params.id],
            organization.id,
            request.params.type,
        );

        const created = new CachedBalance();
        created.amountOpen = 0;
        created.amountPending = 0;
        created.amountPaid = 0;
        created.organizationId = organization.id;
        created.objectId = request.params.id;
        created.objectType = request.params.type;

        const balance = balances.length === 1 ? balances[0] : created;

        if (!(await Context.auth.canAccessReceivableBalance(balance))) {
            // Same error for unknown ids and ids of other organizations
            throw Context.auth.notFoundOrNoAccess();
        }

        // Note: the cache updates are disabled because they caused performance issues
        // BalanceItemService.scheduleOrganizationUpdate / scheduleMemberUpdate / scheduleUserUpdate

        const balanceItemWhere = await ReceivableBalanceService.getBalanceItemWhere(
            request.params.type,
            request.params.id,
        );

        const paymentModels = await Payment.select()
            .where('organizationId', organization.id)
            .andWhere(SQL.whereNot('status', PaymentStatus.Failed))
            .join(
                SQL.join(BalanceItemPayment.table).where(
                    SQL.column(BalanceItemPayment.table, 'paymentId'),
                    SQL.column(Payment.table, 'id'),
                ),
            )
            .join(
                SQL.join(BalanceItem.table).where(
                    SQL.column(BalanceItemPayment.table, 'balanceItemId'),
                    SQL.column(BalanceItem.table, 'id'),
                ),
            )
            .andWhere(balanceItemWhere)
            .groupBy(SQL.column(Payment.table, 'id'))
            .fetch();

        const invoiceModels = await GetReceivableBalanceEndpoint.getInvoices(
            organization.id,
            request.params.type,
            request.params.id,
            balanceItemWhere,
        );

        // Flush caches (this makes sure that we do a reload in the frontend after a registration or change, we get the newest balances)
        // await BalanceItemService.flushCaches(organization.id);
        const balanceItemModels = await CachedBalance.balanceForObjects(
            organization.id,
            [request.params.id],
            request.params.type,
        );
        const balanceItems = await BalanceItem.getStructureWithPayments(balanceItemModels);
        const payments = await AuthenticatedStructures.paymentsGeneral(paymentModels, false);

        // The payments are built without permission checks, which also leaves out the ids at the
        // payment provider. They follow the same rule as in paymentsGeneral
        if (await Context.auth.canManagePayments(organization.id)) {
            await loadProviderPaymentIds(payments);
        }
        const invoices = await AuthenticatedStructures.invoices(invoiceModels, true);

        const base = await AuthenticatedStructures.receivableBalance(balance);

        return new Response(
            DetailedReceivableBalance.create({
                ...base,
                balanceItems,
                payments,
                invoices,
            }),
        );
    }

    /**
     * All invoices that are related to this receivable balance: invoices that invoiced one of the
     * balance items of this receivable balance, and for organizations also invoices that are
     * directly addressed to the paying organization.
     */
    private static async getInvoices(
        organizationId: string,
        type: ReceivableBalanceType,
        id: string,
        balanceItemWhere: SQLWhere,
    ): Promise<Invoice[]> {
        const invoiceModels = await Invoice.select()
            .where('organizationId', organizationId)
            .join(
                SQL.join(InvoicedBalanceItem.table).where(
                    SQL.column(InvoicedBalanceItem.table, 'invoiceId'),
                    SQL.column(Invoice.table, 'id'),
                ),
            )
            .join(
                SQL.join(BalanceItem.table).where(
                    SQL.column(InvoicedBalanceItem.table, 'balanceItemId'),
                    SQL.column(BalanceItem.table, 'id'),
                ),
            )
            .andWhere(balanceItemWhere)
            .groupBy(SQL.column(Invoice.table, 'id'))
            .fetch();

        if (type === ReceivableBalanceType.organization) {
            const directInvoices = await Invoice.select()
                .where('organizationId', organizationId)
                .where('payingOrganizationId', id)
                .fetch();

            for (const invoice of directInvoices) {
                if (!invoiceModels.some((i) => i.id === invoice.id)) {
                    invoiceModels.push(invoice);
                }
            }
        }

        // Oldest first
        invoiceModels.sort((a, b) =>
            Sorter.byDateValue(b.invoicedAt ?? b.createdAt, a.invoicedAt ?? a.createdAt),
        );
        return invoiceModels;
    }
}
