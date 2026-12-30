import { SimpleError } from '@stamhoofd/common-errors';
import type { Payment } from '@stamhoofd/models';
import { BalanceItemPayment, Invoice, InvoicedBalanceItem } from '@stamhoofd/models';
import { CreditAccount } from '@stamhoofd/models/models/CreditAccount.js';
import { CreditMutation } from '@stamhoofd/models/models/CreditMutation.js';
import type { InvoiceStruct } from '@stamhoofd/structures';
import { BalanceItemType, PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { CreditMutationType, CreditUsage } from '@stamhoofd/structures/billing/CreditBalance.js';
import { Formatter } from '@stamhoofd/utility';

/**
 * Which credits a payment used, for the invoice of that payment. See CreditService to use credits.
 */
export class CreditUsageService {
    /** Returns the usages per payment id */
    static async getForPayments(payments: Payment[]): Promise<Map<string, CreditUsage[]>> {
        const result = new Map<string, CreditUsage[]>();
        const paymentIds = payments
            .filter((payment) => payment.method === PaymentMethod.Credits)
            .map((payment) => payment.id);
        if (paymentIds.length === 0) {
            return result;
        }

        const mutations = await CreditMutation.select()
            .where('paymentId', paymentIds)
            .where('type', CreditMutationType.Usage)
            .fetch();
        const accounts = await CreditAccount.getByIDs(
            ...Formatter.uniqueArray(mutations.map((mutation) => mutation.accountId)),
        );
        const invoices = await this.getPurchaseInvoices(
            Formatter.uniqueArray(mutations.map((mutation) => mutation.balanceItemId ?? '')),
        );

        for (const mutation of mutations) {
            const usages = result.get(mutation.paymentId!) ?? [];
            result.set(mutation.paymentId!, usages);

            const balanceItemId = mutation.balanceItemId ?? '';
            const existing = usages.find((usage) => usage.balanceItemId === balanceItemId);
            if (existing) {
                existing.amount -= mutation.amount;
                continue;
            }
            const account = accounts.find((a) => a.id === mutation.accountId)!;
            const invoice = invoices.get(balanceItemId);
            usages.push(
                CreditUsage.create({
                    balanceItemId,
                    amount: -mutation.amount,
                    VATPercentage: account.VATPercentage,
                    VATExcempt: account.VATExcempt,
                    invoiceNumber: invoice?.number ?? null,
                    invoicedAt: invoice?.invoicedAt ?? null,
                }),
            );
        }
        for (const [paymentId, usages] of result) {
            result.set(
                paymentId,
                usages.filter((usage) => usage.amount !== 0),
            );
        }
        return result;
    }

    /** The first invoice or receipt of every purchase */
    static async getPurchaseInvoices(balanceItemIds: string[]) {
        const items = await InvoicedBalanceItem.select()
            .where('balanceItemId', balanceItemIds)
            .where('type', BalanceItemType.CreditPurchase)
            .where('balanceInvoicedAmount', '>', 0)
            .orderBy('createdAt')
            .fetch();
        const invoices = await Invoice.getByIDs(
            ...Formatter.uniqueArray(items.map((item) => item.invoiceId)),
        );
        const result = new Map<string, Invoice>();
        for (const item of items) {
            const invoice = invoices.find((i) => i.id === item.invoiceId && i.number);
            if (invoice && !result.has(item.balanceItemId)) {
                result.set(item.balanceItemId, invoice);
            }
        }
        return result;
    }

    /** The payments with credits of a purchase that isn't invoiced yet, and isn't paid by one of these payments either */
    static async getPaymentsWithoutPurchaseInvoice(payments: Payment[]): Promise<Payment[]> {
        const usagesPerPayment = await this.getForPayments(payments);
        const amounts = new Map<string, number>();
        for (const usage of [...usagesPerPayment.values()].flat()) {
            if (!usage.invoiceNumber) {
                const amount = amounts.get(usage.balanceItemId) ?? 0;
                amounts.set(usage.balanceItemId, amount + usage.amount);
            }
        }
        const ids = [...amounts].filter(([, amount]) => amount !== 0).map(([id]) => id);
        if (ids.length === 0) {
            return [];
        }

        const purchases = await BalanceItemPayment.select()
            .where(
                'paymentId',
                payments.map((payment) => payment.id),
            )
            .where('balanceItemId', ids)
            .where('price', '>', 0)
            .fetch();
        const missing = ids.filter((id) => !purchases.some((p) => p.balanceItemId === id));
        return payments.filter((payment) =>
            usagesPerPayment
                .get(payment.id)
                ?.some((usage) => missing.includes(usage.balanceItemId)),
        );
    }

    static notInvoicedError() {
        return new SimpleError({
            code: 'credits_not_invoiced',
            message: 'The purchase of these credits has no invoice yet',
            human: $t(
                'De aankoop van deze credits heeft nog geen factuur. Factureer eerst die aankoop, of wacht tot ze betaald is.',
            ),
        });
    }

    /**
     * An invoice should have exactly the credits that its payments used, with the VAT of their purchase
     */
    static async validateInvoice(invoice: InvoiceStruct, payments: Payment[]) {
        if (
            payments.some(
                (payment) =>
                    payment.method === PaymentMethod.Credits &&
                    payment.status !== PaymentStatus.Succeeded,
            )
        ) {
            // The credits are returned when the other payment fails
            throw new SimpleError({
                code: 'pending_credits',
                message: 'You cannot invoice credits that are still reserved',
                human: $t(
                    'Je kan deze betaling met credits pas factureren als ook de rest van het bedrag betaald is.',
                ),
            });
        }

        const expected = new Map<string, CreditUsage>();
        for (const usage of [...(await this.getForPayments(payments)).values()].flat()) {
            const existing = expected.get(usage.balanceItemId);
            if (existing) {
                existing.amount += usage.amount;
            } else {
                expected.set(usage.balanceItemId, usage);
            }
        }

        for (const item of invoice.items) {
            if (item.type !== BalanceItemType.CreditUsage) {
                continue;
            }
            const usage = expected.get(item.balanceItemId);
            if (
                !usage ||
                item.VATExcempt !== usage.VATExcempt ||
                item.VATPercentage !== usage.VATPercentage
            ) {
                throw this.invalidError();
            }
            const isPurchasedHere = invoice.items.some(
                (i) =>
                    i.type === BalanceItemType.CreditPurchase &&
                    i.balanceItemId === item.balanceItemId &&
                    i.balanceInvoicedAmount > 0,
            );
            if (!usage.invoiceNumber && !isPurchasedHere) {
                throw this.notInvoicedError();
            }
            // Can refer to an invoice that was created in the meantime
            item.description = usage.description;
            usage.amount += item.balanceInvoicedAmount;
        }
        if ([...expected.values()].some((usage) => usage.amount !== 0)) {
            throw this.invalidError();
        }
    }

    private static invalidError() {
        return new SimpleError({
            code: 'invalid_credits',
            message: 'The credits on the invoice do not match the credits of its payments',
        });
    }
}
