import type { Histogram } from '@opentelemetry/api';
import {
    paymentProviderHttpOutcome,
    paymentProviderRequests,
    paymentProviderTransportOutcome,
    startPaymentProviderRequest,
    type PaymentProviderRequest,
} from '@stamhoofd/models/helpers/paymentProviderRequest.js';
import { durationOptions, onApplicationMeter } from '@stamhoofd/node-application/metrics';
import axios, { type AxiosResponse } from 'axios';

let duration: Histogram | undefined;

function recordRequest(message: unknown) {
    const { duration: milliseconds, ...attributes } = message as PaymentProviderRequest;
    duration?.record(milliseconds, attributes);
}

onApplicationMeter((meter) => {
    if (duration) paymentProviderRequests.unsubscribe(recordRequest);
    // Histogram counts are completed attempts; HTTP success does not imply payment success.
    duration = meter?.createHistogram('stamhoofd.payment.provider.request.duration', durationOptions);
    if (duration) paymentProviderRequests.subscribe(recordRequest);
});

export async function measurePaymentProviderAxiosRequest<T extends AxiosResponse>(
    provider: 'buckaroo' | 'mollie',
    operation: string,
    request: () => Promise<T>,
): Promise<T> {
    const finish = startPaymentProviderRequest(provider, operation);
    try {
        const response = await request();
        finish?.(paymentProviderHttpOutcome(response.status));
        return response;
    } catch (error) {
        if (finish && axios.isAxiosError(error)) {
            if (error.response) {
                finish(paymentProviderHttpOutcome(error.response.status));
            } else if (error.request) {
                finish(paymentProviderTransportOutcome(error));
            }
        }
        throw error;
    }
}
