import type { Organization, Payment } from '@stamhoofd/models';
import { PaymentMethod, PaymentStatus } from '@stamhoofd/structures';

/**
 * How to pay an invoice. The PDF and the XML of an invoice are sent together, so they have to tell the same.
 */
export class InvoicePaymentHelper {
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

    /** The account can be different per payment, e.g. for a webshop with its own account */
    static getTransferSettings(payment: Payment | null, organization: Organization) {
        const settings = organization.mappedTransferSettings;
        return payment?.transferSettings?.fillMissing(settings) ?? settings;
    }
}
