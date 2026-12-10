import type { Counter } from '@opentelemetry/api';
import { isSimpleError, isSimpleErrors, type SimpleError } from '@stamhoofd/common-errors';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';

type Flow = 'webshop' | 'registration';
type SubmissionOutcome = 'completed' | 'pending_payment' | 'rejected';
type Outcome = SubmissionOutcome | 'unavailable' | 'technical_failure';

export type CheckoutResult<T> = {
    response: T;
    outcome: SubmissionOutcome;
};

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
export async function recordCheckout<T>(flow: Flow, work: () => Promise<CheckoutResult<T>>) {
    attempts?.add(1, { flow });
    const sink = outcomes;
    let outcome: Outcome = 'technical_failure';
    try {
        const result = await work();
        outcome = result.outcome;
        return result.response;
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
