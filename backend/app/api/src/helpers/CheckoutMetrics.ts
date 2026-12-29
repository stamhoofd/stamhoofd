/**
 * Counts one attempt per decoded checkout submission, even when no trace was sampled.
 * The outcome describes what happened before the handler returned or threw:
 *
 * - `completed`: accepted, including bank transfers that haven't been paid yet.
 * - `pending_payment`: waiting for an online payment. Later callbacks are counted separately.
 * - `rejected`: a business rule or payment decline prevented checkout, e.g. a sold-out group.
 * - `unavailable`: registration exceeded its queue wait limit while still connected.
 * - `disconnected`: the connection had closed before saving. The cause is unknown.
 * - `technical_failure`: a server, configuration or provider error prevented checkout.
 *
 * @packageDocumentation
 */
import type { Counter } from '@opentelemetry/api';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import type { SimpleError } from '@stamhoofd/common-errors';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import { PaymentStatus } from '@stamhoofd/structures';
import type { OrderResponse, RegisterResponse } from '@stamhoofd/structures';

import { observeAsyncMethod } from './observeAsyncMethod.js';
import { StaleCheckoutError } from './StaleCheckoutError.js';

export type CheckoutFlow = 'webshop' | 'registration';
type SubmissionOutcome = 'completed' | 'pending_payment' | 'rejected';
export type CheckoutOutcome =
    | SubmissionOutcome
    | 'disconnected'
    | 'unavailable'
    | 'technical_failure';

let attempts: Counter | undefined;
let outcomes: Counter | undefined;
onApplicationMeter((meter) => {
    attempts = meter?.createCounter('stamhoofd.checkout.attempts');
    outcomes = meter?.createCounter('stamhoofd.checkout.outcomes');
});

/**
 * A named client error normally describes a refusal, such as `payment_failed`
 * for a declined payment. Provider setup and request failures can also reach
 * clients as 4xx errors, sometimes without a code. Treat these as technical
 * failures even when grouped with validation errors.
 */
function isExpectedRejection(error: SimpleError): boolean {
    const status = error.statusCode ?? 400;
    return (
        status >= 400 &&
        status < 500 &&
        error.code !== '' &&
        error.code !== 'buckaroo_error' &&
        error.code !== 'not_configured' &&
        error.code !== 'payment_provider_not_configured' &&
        error.code !== 'payment_provider_unavailable'
    );
}

/** Counts one decoded checkout submission and its outcome, independently of trace sampling. */
async function recordCheckout<T>(
    flow: CheckoutFlow,
    work: () => Promise<T>,
    classify: (result: T) => SubmissionOutcome,
): Promise<T> {
    attempts?.add(1, { flow });
    const sink = outcomes;
    let outcome: CheckoutOutcome = 'technical_failure';
    try {
        const result = await work();
        outcome = classify(result);
        return result;
    } catch (error) {
        if (error instanceof StaleCheckoutError) {
            outcome = error.reason === 'queue_timeout' ? 'unavailable' : 'disconnected';
        } else if (
            isSimpleError(error)
                ? isExpectedRejection(error)
                : isSimpleErrors(error) && error.errors.every(isExpectedRejection)
        ) {
            outcome = 'rejected';
        }
        throw error;
    } finally {
        sink?.add(1, { flow, outcome });
    }
}

/** Counts a decoded webshop submission once, including refusals before an order is saved. */
export const recordWebshopCheckout = observeAsyncMethod<{ body: OrderResponse }>((work) =>
    recordCheckout('webshop', work, ({ body: { order } }) =>
        order.payment && order.validAt === null ? 'pending_payment' : 'completed',
    ),
);

/** Counts a decoded registration checkout once, regardless of the number of registrations. */
export const recordRegistrationCheckout = observeAsyncMethod<{ body: RegisterResponse }>((work) =>
    recordCheckout('registration', work, ({ body: { payment } }) => {
        if (payment?.status === PaymentStatus.Failed) return 'rejected';
        if (payment?.provider && payment.status !== PaymentStatus.Succeeded)
            return 'pending_payment';
        return 'completed';
    }),
);
