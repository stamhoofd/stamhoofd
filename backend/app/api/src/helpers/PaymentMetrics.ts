import type { Counter, Histogram } from '@opentelemetry/api';
import { Database } from '@stamhoofd/node-database';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import type { Payment } from '@stamhoofd/models';
import { PaymentType } from '@stamhoofd/structures';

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

export function recordStripeWebhookOutcome(outcome: StripeWebhookOutcome) {
    webhookOutcomes?.add(1, { outcome });
}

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
