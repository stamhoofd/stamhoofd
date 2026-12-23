import {
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    field,
    IntegerDecoder,
} from '@stamhoofd/common-encoding';

/**
 * Money of a Stripe account that is not on the bank account of the organization yet.
 */
export class StripeBalanceResponse extends AutoEncoder {
    /**
     * Everything that still has to arrive, including payouts that are on their way.
     */
    @field({ decoder: IntegerDecoder })
    waitingAmount: number;

    /**
     * The part of the waiting amount in the next payout. Null when it isn't known, such as when payouts are paused.
     */
    @field({ decoder: IntegerDecoder, nullable: true })
    nextPayoutAmount: number | null = null;

    /**
     * When the payout arrives if Stripe already created it, otherwise when Stripe is expected to send it.
     */
    @field({ decoder: DateDecoder, nullable: true })
    nextPayoutDate: Date | null = null;

    /**
     * Stripe didn't create the next payout yet, so its amount and date can still change.
     */
    @field({ decoder: BooleanDecoder })
    isNextPayoutEstimated = false;
}
