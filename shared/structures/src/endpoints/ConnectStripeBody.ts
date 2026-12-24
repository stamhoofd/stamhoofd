import { AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';

/**
 * What we already fill in at Stripe for a new account.
 */
export class ConnectStripeBody extends AutoEncoder {
    /** One of the companies of the organization. */
    @field({ decoder: StringDecoder })
    companyId: string;

    @field({ decoder: StringDecoder })
    website: string;
}
