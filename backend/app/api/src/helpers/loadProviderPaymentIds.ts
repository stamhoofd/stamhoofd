import type { Payment } from '@stamhoofd/models';
import { MolliePayment, StripePaymentIntent } from '@stamhoofd/models';
import { PaymentProvider } from '@stamhoofd/structures';

/**
 * Loads the id that Mollie or Stripe gave to each payment, by payment id: `tr_…` for a Mollie
 * payment, `re_…` for a Mollie refund and `pi_…` for a Stripe payment intent.
 * Payments without such an id are missing from the result.
 */
export async function loadProviderPaymentIds(payments: Payment[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();

    const mollieIds = payments
        .filter((p) => p.provider === PaymentProvider.Mollie)
        .map((p) => p.id);
    if (mollieIds.length > 0) {
        const molliePayments = await MolliePayment.select().where('paymentId', mollieIds).fetch();
        for (const molliePayment of molliePayments) {
            result.set(molliePayment.paymentId, molliePayment.mollieId);
        }
    }

    const stripeIds = payments
        .filter((p) => p.provider === PaymentProvider.Stripe)
        .map((p) => p.id);
    if (stripeIds.length > 0) {
        const intents = await StripePaymentIntent.select().where('paymentId', stripeIds).fetch();
        for (const intent of intents) {
            result.set(intent.paymentId, intent.stripeIntentId);
        }
    }

    return result;
}
