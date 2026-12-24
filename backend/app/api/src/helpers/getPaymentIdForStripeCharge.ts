import { logs, SeverityNumber } from '@opentelemetry/api';
import { StripeCheckoutSession, StripePaymentIntent } from '@stamhoofd/models';
import type Stripe from 'stripe';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Find the local payment behind a Stripe charge: charge metadata → application fee's originating
 * transaction metadata → StripePaymentIntent → StripeCheckoutSession. Returns null when nothing
 * matches: the caller decides whether that is an error.
 *
 * The `stripePlatform` client must not be account-scoped: checkout sessions live on the platform
 * account, except those of a direct charge.
 */
export async function getPaymentIdForStripeCharge(
    charge: Stripe.Charge,
    {
        stripePlatform,
        directChargeAccount,
    }: {
        stripePlatform: Stripe;
        /** The connected account that has the payment intent and checkout session of a direct charge. */
        directChargeAccount?: string;
    },
): Promise<string | null> {
    // A destination charge shows up twice: as the platform charge (the application fee's
    // originating transaction) and as the charge on the connected account. Both point to the same
    // payment, so both are usable candidates.
    const candidates: Stripe.Charge[] = [charge];

    if (charge.application_fee && typeof charge.application_fee !== 'string') {
        const originatingTransaction = charge.application_fee.originating_transaction;
        if (originatingTransaction && typeof originatingTransaction !== 'string') {
            candidates.push(originatingTransaction as Stripe.Charge);
        }
    }

    for (const candidate of candidates) {
        const paymentId = candidate.metadata?.payment;
        if (paymentId) {
            return paymentId;
        }
    }

    // Historical bug where we didn't save payment in metadata: try to look it up by payment intent
    for (const candidate of candidates) {
        if (!candidate.payment_intent) {
            continue;
        }
        const paymentIntentId =
            typeof candidate.payment_intent === 'string'
                ? candidate.payment_intent
                : candidate.payment_intent.id;

        const stripePayments = await StripePaymentIntent.where(
            {
                stripeIntentId: paymentIntentId,
            },
            { limit: 1 },
        );

        if (stripePayments.length === 1) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Found missing Stripe payment metadata',
            });
            return stripePayments[0].paymentId;
        }

        // Probably a card payment: search for the checkout session
        const checkoutSessions = await stripePlatform.checkout.sessions.list(
            { payment_intent: paymentIntentId },
            { stripeAccount: directChargeAccount },
        );

        if (checkoutSessions.data.length !== 1) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'No checkout sessions found for Stripe payment intent',
            });
            continue;
        }

        const stripeCheckoutSessions = await StripeCheckoutSession.where(
            {
                stripeSessionId: checkoutSessions.data[0].id,
            },
            { limit: 1 },
        );

        if (stripeCheckoutSessions.length === 1) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Found missing Stripe payment metadata',
            });
            return stripeCheckoutSessions[0].paymentId;
        }

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'No payment found for Stripe checkout session',
        });
    }

    return null;
}
