import Stripe from 'stripe';
import { passthroughFetch } from './passthroughFetch.js';
import { measurePaymentProviderRequest } from './PaymentProviderMetrics.js';

/** Measure individual Stripe SDK attempts before retry handling and decoding. */
export function stripeHttpClient(): Stripe.HttpClient {
    const client =
        STAMHOOFD.environment === 'test'
            ? Stripe.createFetchHttpClient(passthroughFetch)
            : Stripe.createNodeHttpClient();
    return {
        getClientName: (): string => client.getClientName(),
        makeRequest: (...args): Promise<Stripe.HttpClientResponse> =>
            measurePaymentProviderRequest('stripe', () => client.makeRequest(...args)),
    };
}
