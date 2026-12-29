import { logs } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Email } from '@stamhoofd/email';
import type { File, PaymentCustomer } from '@stamhoofd/structures';
import { BalanceItemType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { CreditService } from '../services/CreditService.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Sends a copy of the pro forma invoices and invoices for credits to Stamhoofd, to keep an eye on them. Never throws: the
 * document already exists.
 */
export async function sendCreditsCopy({
    organizationId,
    title,
    number,
    customer,
    items,
    price,
    reference,
    pdf,
    filename,
}: {
    organizationId: string;
    title: string;
    number: string;
    customer: PaymentCustomer;
    items: { type: BalanceItemType }[];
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
        // The types of the lines of a manual invoice are chosen by the organization that creates it
        if (!(await CreditService.isSeller(organizationId))) {
            return;
        }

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
