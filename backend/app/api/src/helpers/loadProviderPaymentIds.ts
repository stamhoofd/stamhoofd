import { MolliePayment, StripePaymentIntent } from '@stamhoofd/models';
import type { PaymentGeneral } from '@stamhoofd/structures';
import { PaymentProvider } from '@stamhoofd/structures';

/**
 * Sets the id that Mollie or Stripe gave to each payment: `tr_…` for a Mollie payment, `re_…` for
 * a Mollie refund, `chb_…` for a Mollie chargeback and `pi_…` for a Stripe payment intent.
 * Payments without such an id keep `null`.
 *
 * Only call this for someone who may manage the payments of the organization.
 */
export async function loadProviderPaymentIds(payments: PaymentGeneral[]): Promise<void> {
    const providerPaymentIds = new Map<string, string>();

    const mollieIds = payments
        .filter((p) => p.provider === PaymentProvider.Mollie)
        .map((p) => p.id);
    if (mollieIds.length > 0) {
        const molliePayments = await MolliePayment.select().where('paymentId', mollieIds).fetch();
        for (const molliePayment of molliePayments) {
            providerPaymentIds.set(molliePayment.paymentId, molliePayment.mollieId);
        }
    }

    const stripeIds = payments
        .filter((p) => p.provider === PaymentProvider.Stripe)
        .map((p) => p.id);
    if (stripeIds.length > 0) {
        // A payment has one payment intent: it is created together with the payment
        const intents = await StripePaymentIntent.select().where('paymentId', stripeIds).fetch();
        for (const intent of intents) {
            providerPaymentIds.set(intent.paymentId, intent.stripeIntentId);
        }
    }

    for (const payment of payments) {
        payment.providerPaymentId = providerPaymentIds.get(payment.id) ?? null;
    }
}
