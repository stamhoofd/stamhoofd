import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { Image } from './files/Image.js';

export class OrganizationInvoiceSettings extends AutoEncoder {
    /**
     * Whether we reset the invoice numbers yearly on the start of this month.
     * Disabled by default.
     *
     * 1 = january
     */
    @field({ decoder: IntegerDecoder, nullable: true })
    resetMonth: number | null;

    @field({ decoder: IntegerDecoder, defaultValue: () => 6 })
    padZeroLength: number;

    /**
     * If this is set to true, resetMonth is expected to be 1 (january)
     */
    @field({ decoder: BooleanDecoder, defaultValue: () => false })
    prefixYear: boolean;

    /**
     * To differentiate multiple invoice numbering systems used across multiple online systems
     * E.g. 'STA-', 'KEEO-
     */
    @field({ decoder: StringDecoder })
    fixedPrefix: string;

    @field({ decoder: Image, nullable: true })
    background: Image | null;

    /**
     * Use a different background for the 2nd and later backgrounds
     */
    @field({ decoder: Image, nullable: true })
    secondBackground: Image | null;

    /**
     * Send a copy of invoice XML to these email addresses.
     * Generally the go to way for implementing PEPPOL or importing it in your finance system.
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), version: 399 })
    forwardEmailHandlers: string[];

    /**
     * Only send XML's for customers with a VAT number OR custom peppol endpoint
     */
    @field({ decoder: BooleanDecoder, version: 399, defaultValue: () => true })
    forwardOnlyVAT: boolean;

    /**
     * Sell credits as multi-purpose vouchers: without VAT and with a receipt instead of an invoice. The VAT is due when
     * they are used. By default, the VAT is due when they are bought.
     */
    @field({ decoder: BooleanDecoder, defaultValue: () => false, ...NextVersion })
    multiPurposeCredits: boolean;
}
