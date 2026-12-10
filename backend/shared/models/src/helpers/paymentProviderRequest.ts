import { channel } from 'node:diagnostics_channel';

export const paymentProviderRequests = channel('stamhoofd.payment.provider.request');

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

export type PaymentProviderRequest = {
    provider: Provider;
    operation: string;
    outcome: Outcome;
    duration: number;
};

/** Start timing one outbound attempt. Supply only a fixed operation name. */
export function startPaymentProviderRequest(provider: Provider, operation: string) {
    if (!paymentProviderRequests.hasSubscribers) return;
    const start = performance.now();
    let finished = false;
    return (outcome: Outcome | undefined) => {
        if (finished || !outcome) return;
        finished = true;
        const measurement: PaymentProviderRequest = {
            provider,
            operation,
            outcome,
            duration: performance.now() - start,
        };
        paymentProviderRequests.publish(measurement);
    };
}

export function paymentProviderHttpOutcome(status: number): Outcome {
    if (status >= 200 && status < 300) return 'success';
    if (status === 429) return 'rate_limited';
    if (status >= 400 && status < 500) return 'client_error';
    if (status >= 500 && status < 600) return 'server_error';
    return 'unexpected_status';
}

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
