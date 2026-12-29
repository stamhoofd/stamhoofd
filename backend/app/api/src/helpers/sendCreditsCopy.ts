import { logs } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Email } from '@stamhoofd/email';
import type { File, InvoicedBalanceItem, PaymentCustomer } from '@stamhoofd/structures';
import { BalanceItemType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Sends a copy of the pro forma invoices and invoices for credits to Stamhoofd, to keep an eye on them. Only Stamhoofd
 * sells credits. Never throws: the document already exists.
 */
export async function sendCreditsCopy({
    title,
    number,
    customer,
    items,
    price,
    reference,
    pdf,
    filename,
}: {
    title: string;
    number: string;
    customer: PaymentCustomer;
    items: InvoicedBalanceItem[];
    price: number;
    /** Purchase order number */
    reference: string | null;
    pdf: File | null;
    filename: string;
}) {
    if (!items.some((item) => item.type === BalanceItemType.CreditPurchase)) {
        return;
    }

    try {
        const name = customer.dynamicName;
        const file = await pdf?.withSignedUrl();
        Email.send({
            from: Email.getWebmasterFromEmail(),
            to: [{ email: 'hallo@stamhoofd.be' }],
            subject: `${title} ${number} voor credits: ${name}`,
            type: 'transactional',
            text: [
                `Klant: ${name}`,
                `Bedrag: ${Formatter.price(price)}`,
                ...(reference ? [`Bestelbonnummer: ${reference}`] : []),
            ].join('\n'),
            attachments: file
                ? [{ filename, href: file.getPublicPath(), contentType: 'application/pdf' }]
                : [],
        });
    } catch (error) {
        void reportException({
            error,
            boundary: 'backend.credits.send_copy',
            logger,
            body: 'Failed to send a copy of a document for credits',
        });
    }
}
