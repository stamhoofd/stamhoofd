import { AutoEncoder, field, IntegerDecoder, StringDecoder } from '@stamhoofd/common-encoding';

/**
 * Details of a connected Mollie account that are requested from Mollie and never saved.
 */
export class MollieAccount extends AutoEncoder {
    /**
     * Id of the organization at Mollie, e.g. org_1234567
     */
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: StringDecoder })
    name: string;

    /**
     * Bank account that receives the payouts. Null when unknown or not configured yet.
     */
    @field({ decoder: StringDecoder, nullable: true })
    iban: string | null = null;

    /**
     * Balance that still has to be paid out. Null when unknown.
     */
    @field({ decoder: IntegerDecoder, nullable: true })
    waitingAmount: number | null = null;
}
