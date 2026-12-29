import {
    AutoEncoder,
    BooleanDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';

import { Invoice } from '../billing/Invoice.js';
import { ProFormaInvoice } from '../billing/ProFormaInvoice.js';
import { PaymentGeneral } from '../members/PaymentGeneral.js';

/**
 * If needed, you can extend this class to add extra fields in custom checkout flows.
 */
export class CheckoutResponse extends AutoEncoder {
    /**
     * Used for polling the payment status or showing transfer instructions.
     * Also used for showing a summary on the success page.
     */
    @field({ decoder: PaymentGeneral, nullable: true })
    payment: PaymentGeneral | null = null;

    /**
     * If an invoice is available and created, it will be set here already.
     * When asked for a pro forma invoice, this will be set.
     */
    @field({ decoder: Invoice, nullable: true })
    invoice: Invoice | null = null;

    /**
     * External page to finish the payment
     */
    @field({ decoder: StringDecoder, nullable: true })
    paymentUrl: string | null = null;

    /**
     * Data to put in a QR-code (alternative for the paymentUrl)
     * E.g. Payconiq/Wero payment QR-code
     */
    @field({ decoder: StringDecoder, nullable: true })
    paymentQRCode: string | null = null;

    /**
     * Only set for a pro forma: the available credits of the paying organization. Zero when credits can't be used.
     */
    @field({ decoder: IntegerDecoder, ...NextVersion })
    creditsBalance = 0;

    /**
     * Only set for a pro forma: the part of the price that can be paid with the available credits. The remaining part
     * is always high enough to be paid in another way.
     */
    @field({ decoder: IntegerDecoder, ...NextVersion })
    usableCreditsPrice = 0;

    /**
     * Only set for a pro forma: whether credits can replace every other payment method. Also possible when there is
     * nothing to pay yet, but not when there are too few credits for the future fees of a package.
     */
    @field({ decoder: BooleanDecoder, ...NextVersion })
    canPayAllWithCredits = false;

    /**
     * Set when paying Stamhoofd via transfer: the official invoice is created after receiving the money
     */
    @field({ decoder: ProFormaInvoice, nullable: true, ...NextVersion })
    proFormaInvoice: ProFormaInvoice | null = null;
}
