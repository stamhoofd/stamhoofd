/**
 * Stripe can send several notifications (webhooks) about one payment. The webhook
 * counter describes each delivery. The confirmation histogram measures how long
 * a payment takes to succeed, across all providers checked by the payment service.
 *
 * For example, two Stripe notifications arriving together can produce one `coalesced`
 * and one `handled` outcome. If the check finds the payment still pending, neither
 * delivery adds a confirmation time. A later successful poll can add one even
 * without another webhook.
 *
 * @packageDocumentation
 */
import type { Counter, Histogram } from '@opentelemetry/api';
import { Database } from '@stamhoofd/node-database';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import type { Payment } from '@stamhoofd/models';
import { PaymentType } from '@stamhoofd/structures';

import { SimpleError } from '@stamhoofd/common-errors';
import { observeAsyncMethod } from './observeAsyncMethod.js';

/**
 * Processing result for one decoded Stripe delivery, independent of the HTTP response.
 *
 * - `handled`: the account update or payment check finished, even if nothing changed.
 * - `ignored`: the event type or its contents gave us no action to take.
 * - `missing_local_state`: we couldn't match the event to the required local records.
 * - `coalesced`: a newer delivery replaced this payment's queued check.
 * - `invalid_signature`: the endpoint rejected the delivery during signature verification.
 * - `technical_failure`: processing failed, including errors caught by the payment poll.
 */
export type StripeWebhookOutcome =
    | 'handled'
    | 'ignored'
    | 'missing_local_state'
    | 'coalesced'
    | 'invalid_signature'
    | 'technical_failure';

let webhookOutcomes: Counter | undefined;
let confirmationLatency: Histogram | undefined;
onApplicationMeter((meter) => {
    webhookOutcomes = meter?.createCounter('stamhoofd.payment.stripe_webhook.outcomes');
    confirmationLatency = meter?.createHistogram('stamhoofd.payment.confirmation.duration', {
        unit: 's',
        advice: {
            explicitBucketBoundaries: [1, 5, 10, 30, 60, 120, 300, 660, 1800, 7200, 86400, 604800],
        },
    });
});

/** Counts one outcome even when verification or processing throws, then propagates the error. */
export const recordStripeWebhookOutcome = observeAsyncMethod<StripeWebhookOutcome>(async (run) => {
    let outcome: StripeWebhookOutcome = 'technical_failure';
    try {
        const result = await run();
        outcome = result;
        return result;
    } catch (error) {
        if (error instanceof SimpleError && error.code === 'invalid_signature')
            outcome = 'invalid_signature';
        throw error;
    } finally {
        webhookOutcomes?.add(1, { outcome });
    }
});

/**
 * Records seconds from local payment creation until the successful status update
 * commits. This includes customer checkout time and any wait for a provider check.
 * A rollback contributes no sample.
 *
 * Call only after a provider poll saves a transition from Created or Pending to
 * Succeeded. A repeat check of an already successful payment adds nothing, but
 * concurrent replicas can observe the same transition. Use the histogram for
 * durations, not to count unique payments.
 */
export async function recordPaymentConfirmation(payment: Payment): Promise<void> {
    const sink = confirmationLatency;
    if (!sink || !payment.provider || payment.type !== PaymentType.Payment) return;
    const { provider } = payment;
    const startedAt = payment.createdAt.getTime();
    await Database.afterCommit(async () => {
        sink.record(Math.max(0, Date.now() - startedAt) / 1000, { provider });
    });
}
