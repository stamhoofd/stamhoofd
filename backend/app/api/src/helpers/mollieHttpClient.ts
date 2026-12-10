import {
    paymentProviderHttpOutcome,
    paymentProviderTransportOutcome,
    startPaymentProviderRequest,
} from '@stamhoofd/models/helpers/paymentProviderRequest.js';
import { HTTPClient } from 'mollie-api-typescript';
import './PaymentProviderMetrics.js';

const operations: [string, RegExp, string][] = [
    ['POST', /^\/v2\/payments$/, 'payment_create'],
    ['GET', /^\/v2\/payments\/[^/]+$/, 'payment_retrieve'],
    ['DELETE', /^\/v2\/payments\/[^/]+$/, 'payment_cancel'],
    ['POST', /^\/v2\/payments\/[^/]+\/refunds$/, 'refund_create'],
    ['GET', /^\/v2\/payments\/[^/]+\/refunds\/[^/]+$/, 'refund_retrieve'],
    ['GET', /^\/v2\/refunds$/, 'refund_list'],
    ['POST', /^\/v2\/customers$/, 'customer_create'],
    ['GET', /^\/v2\/customers\/[^/]+$/, 'customer_retrieve'],
    ['GET', /^\/v2\/customers\/[^/]+\/mandates$/, 'mandate_list'],
    ['DELETE', /^\/v2\/customers\/[^/]+\/mandates\/[^/]+$/, 'mandate_revoke'],
    ['GET', /^\/v2\/profiles$/, 'profile_list'],
    ['GET', /^\/v2\/onboarding\/me$/, 'onboarding_retrieve'],
    ['POST', /^\/v2\/onboarding\/me$/, 'onboarding_submit'],
];

/** Records each SDK fetch through response headers, including next pages and retries. */
export const mollieHttpClient = new HTTPClient({
    async fetcher(input, init) {
        const request = input instanceof Request ? input : new Request(input, init);
        const path = new URL(request.url).pathname;
        const operation =
            operations.find(([verb, route]) => request.method === verb && route.test(path))?.[2] ??
            'other';
        const finish = startPaymentProviderRequest('mollie', operation);
        try {
            const response = init === undefined ? await fetch(input) : await fetch(input, init);
            finish?.(paymentProviderHttpOutcome(response.status));
            return response;
        } catch (error) {
            finish?.(paymentProviderTransportOutcome(error));
            throw error;
        }
    },
});
