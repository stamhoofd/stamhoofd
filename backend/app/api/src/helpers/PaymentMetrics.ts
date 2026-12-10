/**
 * Stripe outcomes count deliveries, including ignored and coalesced events. Confirmation latency
 * measures time from local payment creation to a provider-confirmed success committed locally;
 * retries on an already successful payment do not add samples. Concurrent replicas may observe
 * the same transition, so histogram counts are not unique payments.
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

/** Records the verified event's processing result, or the reason it could not be processed. */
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

/** Observes a provider-confirmed success after its existing status write commits. */
export async function recordPaymentConfirmation(payment: Payment) {
    const sink = confirmationLatency;
    if (!sink || !payment.provider || payment.type !== PaymentType.Payment) return;
    const { provider } = payment;
    const startedAt = payment.createdAt.getTime();
    await Database.afterCommit(async () => {
        sink.record(Math.max(0, Date.now() - startedAt) / 1000, { provider });
    });
}
