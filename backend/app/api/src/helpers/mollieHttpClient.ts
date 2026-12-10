import { HTTPClient } from 'mollie-api-typescript';
import { measurePaymentProviderRequest } from './PaymentProviderMetrics.js';

/** Measure each Mollie SDK fetch, including retries and subsequent pages. */
export const mollieHttpClient = new HTTPClient({
    fetcher: (input, init): Promise<Response> =>
        measurePaymentProviderRequest('mollie', () =>
            init === undefined ? fetch(input) : fetch(input, init),
        ),
});
