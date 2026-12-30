import type { Organization, Payment } from '@stamhoofd/models';
import {
    PaymentMethod,
    PaymentMethodHelper,
    PaymentStatus,
    PaymentType,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

/**
 * How to pay an invoice. The PDF and the XML of an invoice are sent together, so they have to tell the same.
 */
export class InvoicePaymentHelper {
    /** Credits are lines on the invoice, so they don't pay a part of its total */
    static withoutCredits(payments: Payment[]) {
        return payments.filter((payment) => payment.method !== PaymentMethod.Credits);
    }

    /** The payment that tells how to pay what is still open, or how the invoice was paid */
    static getMainPayment(payments: Payment[]): Payment | null {
        const isUnpaid = (payment: Payment) => payment.status !== PaymentStatus.Succeeded;
        // Refunds don't tell anything about how to pay
        const positive = payments.filter((payment) => payment.price > 0);
        return (
            positive.find((p) => isUnpaid(p) && p.method === PaymentMethod.Transfer) ??
            positive.find((p) => isUnpaid(p)) ??
            positive[0] ??
            payments[0] ??
            null
        );
    }

    /**
     * One line per payment method: what is paid, what is paid back, and what is still open. An open transfer has its own
     * line, because it has its own instructions.
     */
    static getLines(payments: Payment[], organization: Organization) {
        const groups = new Map<string, { payment: Payment; price: number }>();
        for (const payment of payments) {
            if (payment.price === 0) {
                continue;
            }
            const key = JSON.stringify([
                payment.method,
                payment.price > 0,
                payment.type === PaymentType.Chargeback,
                payment.status === PaymentStatus.Succeeded,
                this.isOpenTransfer(payment) ? payment.id : null,
            ]);
            const group = groups.get(key);
            if (group) {
                group.price += payment.price;
            } else {
                groups.set(key, { payment, price: payment.price });
            }
        }

        return [...groups.values()]
            .map(({ payment, price }) => ({
                isPaid: payment.status === PaymentStatus.Succeeded,
                title: this.getLineTitle(payment, price).trim(),
                instructions: this.isOpenTransfer(payment)
                    ? this.getTransferInstructions(payment, organization)
                    : [],
            }))
            .sort((a, b) => Number(b.isPaid) - Number(a.isPaid));
    }

    private static isOpenTransfer(payment: Payment) {
        return (
            payment.method === PaymentMethod.Transfer &&
            payment.status !== PaymentStatus.Succeeded &&
            payment.price > 0
        );
    }

    private static getTransferInstructions(payment: Payment, organization: Organization) {
        const { iban } = this.getTransferSettings(payment, organization);
        const description = payment.transferDescription;
        return [
            ...(iban ? [$t('%aZM', { iban })] : []),
            // Not a replacement in the text: a $ has a meaning there
            ...(description ? [$t('%Zr7') + ' ' + description] : []),
        ];
    }

    private static getMethodDescription(method: PaymentMethod) {
        const name = PaymentMethodHelper.getName(method);
        switch (method) {
            case PaymentMethod.Unknown:
                return '';
            case PaymentMethod.PointOfSale:
                return name;
            default:
                return $t('%aZr', { method: name });
        }
    }

    private static getLineTitle(payment: Payment, total: number) {
        const isPaid = payment.status === PaymentStatus.Succeeded;
        const price = Formatter.price(Math.abs(total));
        const method = this.getMethodDescription(payment.method);

        if (payment.type === PaymentType.Chargeback) {
            return $t('%aZO', { price, method });
        }
        if (total < 0) {
            return isPaid ? $t('%aa8', { price, method }) : $t('%aa3', { price, method });
        }
        if (isPaid) {
            return $t('%aZa', { price, method });
        }
        if (payment.method === PaymentMethod.DirectDebit) {
            return $t('%aZt', { price, method });
        }
        return $t('%aaD', { price, method });
    }

    /** The account can be different per payment, e.g. for a webshop with its own account */
    static getTransferSettings(payment: Payment | null, organization: Organization) {
        const settings = organization.mappedTransferSettings;
        return payment?.transferSettings?.fillMissing(settings) ?? settings;
    }
}
