/**
 * Counts decoded submissions independently of trace sampling. Completion means the checkout
 * returned normally without an outstanding provider payment; it does not imply payment receipt.
 * Expected client refusals are rejections, a registration queue timeout is unavailable, and
 * other exceptions are technical failures. Later payment callbacks are counted separately.
 *
 * @packageDocumentation
 */
import type { Counter } from '@opentelemetry/api';
import { isSimpleError, isSimpleErrors, type SimpleError } from '@stamhoofd/common-errors';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import { PaymentStatus, type OrderResponse, type RegisterResponse } from '@stamhoofd/structures';

import { observeAsyncMethod } from './observeAsyncMethod.js';

type Flow = 'webshop' | 'registration';
type SubmissionOutcome = 'completed' | 'pending_payment' | 'rejected';
type Outcome = SubmissionOutcome | 'unavailable' | 'technical_failure';

let attempts: Counter | undefined;
let outcomes: Counter | undefined;
onApplicationMeter((meter) => {
    attempts = meter?.createCounter('stamhoofd.checkout.attempts');
    outcomes = meter?.createCounter('stamhoofd.checkout.outcomes');
});

function isExpectedRejection(error: SimpleError) {
    // Buckaroo wraps failures to create a provider payment in a client-facing error.
    return error.code !== 'buckaroo_error' && (error.statusCode ?? 400) < 500;
}

/** Counts one decoded checkout submission and its outcome, independently of trace sampling. */
async function recordCheckout<T>(
    flow: Flow,
    work: () => Promise<T>,
    classify: (result: T) => SubmissionOutcome,
) {
    attempts?.add(1, { flow });
    const sink = outcomes;
    let outcome: Outcome = 'technical_failure';
    try {
        const result = await work();
        outcome = classify(result);
        return result;
    } catch (error) {
        if (flow === 'registration' && isSimpleError(error) && error.code === 'too_busy') {
            outcome = 'unavailable';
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
