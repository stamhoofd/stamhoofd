import { matchedEndpointName } from '@stamhoofd/node-endpoints';
import type { ServerResponse } from 'node:http';

const operationFamilies = new Map([
    ['HealthEndpoint', 'health'],
    ['CORSPreflightEndpoint', 'preflight'],
    ['CreateTokenEndpoint', 'authentication'],
    ['SignupEndpoint', 'authentication'],
    ['OpenIDConnectStartEndpoint', 'authentication'],
    ['OpenIDConnectCallbackEndpoint', 'authentication'],
    ['OpenIDConnectAuthTokenEndpoint', 'authentication'],
    ['PlaceOrderEndpoint', 'webshop_checkout'],
    ['RegisterMembersEndpoint', 'registration_checkout'],
    ['StripeWebookEndpoint', 'payment'],
    ['ExchangePaymentEndpoint', 'payment'],
    ['GetPaymentEndpoint', 'payment'],
    ['GetOrderByPaymentEndpoint', 'payment'],
    ['HtmlToPdfEndpoint', 'render'],
    ['PdfCacheEndpoint', 'render'],
    ['PrerenderEndpoint', 'render'],
    ['BackupEndpoint', 'backup'],
    ['RedirectEndpoint', 'redirect'],
]);

/** Groups a trusted route match into a fixed set of HTTP metric labels. */
export function httpOperationFamily(response: ServerResponse): string {
    const endpoint = matchedEndpointName(response);
    return endpoint === undefined ? 'unmatched' : (operationFamilies.get(endpoint) ?? 'other');
}
