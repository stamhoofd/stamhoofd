import {
    AutoEncoder,
    DateDecoder,
    EnumDecoder,
    field,
    StringDecoder,
    URLDecoder,
} from '@stamhoofd/common-encoding';
import { v4 as uuidv4 } from 'uuid';
import { BalanceItemType } from '../BalanceItem.js';
import { File } from '../files/File.js';
import { PaymentMandate } from '../PaymentMandate.js';
import { PaymentMethod } from '../PaymentMethod.js';
import { Invoice } from './Invoice.js';

/**
 * A quote with a number, which a school or company needs to create a purchase order. It isn't an invoice. The buyer
 * chooses to pay it, and gets the invoice after that, or to get the invoice first and pay it later.
 */
export class ProFormaInvoice extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    /**
     * Unique per seller, in a separate series from the invoices
     */
    @field({ decoder: StringDecoder })
    number: string;

    /**
     * What will be invoiced. This invoice never has a number. It has the open payments: a transfer and/or the last
     * online payment.
     */
    @field({ decoder: Invoice })
    invoice: Invoice;

    @field({ decoder: StringDecoder, nullable: true })
    purchaseOrderNumber: string | null = null;

    /**
     * The official invoice, if it already exists
     */
    @field({ decoder: Invoice, nullable: true })
    createdInvoice: Invoice | null = null;

    @field({ decoder: File, nullable: true })
    pdf: File | null = null;

    @field({ decoder: DateDecoder })
    createdAt: Date = new Date();

    /**
     * The credits that are bought with this pro forma invoice, next to the existing balance items
     */
    get credits() {
        return this.invoice.items
            .filter((item) => item.type === BalanceItemType.CreditPurchase)
            .reduce((sum, item) => sum + Math.max(0, item.balanceInvoicedAmount), 0);
    }
}

export class PatchProFormaInvoiceRequest extends AutoEncoder {
    @field({ decoder: StringDecoder, nullable: true })
    purchaseOrderNumber: string | null = null;
}

export class ConvertProFormaInvoiceRequest extends AutoEncoder {
    /**
     * Required: without a purchase order, the invoice is only created after paying
     */
    @field({ decoder: StringDecoder, nullable: true })
    purchaseOrderNumber: string | null = null;
}

export class PayProFormaInvoiceRequest extends AutoEncoder {
    /**
     * Mentioned on the invoice. Ignored if the invoice already exists.
     */
    @field({ decoder: StringDecoder, nullable: true })
    purchaseOrderNumber: string | null = null;

    /**
     * Unknown when paying with a mandate
     */
    @field({ decoder: new EnumDecoder(PaymentMethod) })
    paymentMethod: PaymentMethod;

    /**
     * Pay with a saved card or bank account
     */
    @field({ decoder: PaymentMandate, nullable: true })
    mandate: PaymentMandate | null = null;

    /**
     * Required for online payments
     */
    @field({ decoder: new URLDecoder({ allowedProtocols: ['https:'] }), nullable: true })
    redirectUrl: URL | null = null;

    @field({ decoder: new URLDecoder({ allowedProtocols: ['https:'] }), nullable: true })
    cancelUrl: URL | null = null;
}
