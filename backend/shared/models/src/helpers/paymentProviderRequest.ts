import type { Histogram } from '@opentelemetry/api';
import { durationOptions, onApplicationMeter } from '@stamhoofd/node-application/metrics';

type Provider = 'buckaroo' | 'mollie' | 'payconiq' | 'stripe';
type Outcome =
    | 'success'
    | 'rate_limited'
    | 'client_error'
    | 'server_error'
    | 'unexpected_status'
    | 'timeout'
    | 'cancelled'
    | 'transport_error';

let duration: Histogram | undefined;
onApplicationMeter((meter) => {
    duration = meter?.createHistogram(
        'stamhoofd.payment.provider.request.duration',
        durationOptions,
    );
});

/**
 * Start one timer per outbound attempt, including each retry and page.
 * Only the first defined outcome counts: a timeout can also trigger an error.
 * Returns `undefined` when metrics are disabled.
 */
export function startPaymentProviderRequest(
    provider: Provider,
): ((outcome: Outcome | undefined) => void) | undefined {
    if (!duration) return;
    const start = performance.now();
    let finished = false;
    return (outcome): void => {
        if (finished || !outcome) return;
        finished = true;
        duration?.record(performance.now() - start, { provider, outcome });
    };
}

/** Classify the HTTP status. `success` means HTTP 2xx, regardless of the payment status. */
export function paymentProviderHttpOutcome(status: number): Outcome {
    if (status >= 200 && status < 300) return 'success';
    if (status === 429) return 'rate_limited';
    if (status >= 400 && status < 500) return 'client_error';
    if (status >= 500 && status < 600) return 'server_error';
    return 'unexpected_status';
}

/** Classify a transport failure, or return `undefined` for recognized request setup errors. */
export function paymentProviderTransportOutcome(error: unknown): Outcome | undefined {
    try {
        if (error instanceof Error) {
            const cause = error.cause;
            const code =
                'code' in error
                    ? error.code
                    : cause instanceof Error && 'code' in cause
                      ? cause.code
                      : undefined;
            if (
                error.name === 'TimeoutError' ||
                code === 'ETIMEDOUT' ||
                code === 'ECONNABORTED' ||
                code === 'UND_ERR_CONNECT_TIMEOUT' ||
                code === 'UND_ERR_HEADERS_TIMEOUT'
            ) {
                return 'timeout';
            }
            if (error.name === 'AbortError' || code === 'ERR_CANCELED') return 'cancelled';
            if (
                code === 'ERR_INVALID_URL' ||
                code === 'ERR_INVALID_CHAR' ||
                code === 'ERR_INVALID_HTTP_TOKEN' ||
                code === 'ERR_UNESCAPED_CHARACTERS' ||
                code === 'UND_ERR_INVALID_ARG'
            ) {
                return undefined;
            }
        }
    } catch {
        // Preserve the provider error even if it has throwing accessors.
    }
    return 'transport_error';
}
