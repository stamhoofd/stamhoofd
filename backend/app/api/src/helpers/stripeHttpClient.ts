import {
    paymentProviderHttpOutcome,
    paymentProviderTransportOutcome,
    startPaymentProviderRequest,
} from '@stamhoofd/models/helpers/paymentProviderRequest.js';
import Stripe from 'stripe';
import './PaymentProviderMetrics.js';
import { passthroughFetch } from './passthroughFetch.js';

const operations: [string, RegExp, string][] = [
    ['POST', /^\/v1\/payment_methods$/, 'payment_method_create'],
    ['POST', /^\/v1\/payment_intents$/, 'payment_intent_create'],
    ['GET', /^\/v1\/payment_intents\/[^/]+$/, 'payment_intent_retrieve'],
    ['POST', /^\/v1\/payment_intents\/[^/]+\/cancel$/, 'payment_intent_cancel'],
    ['POST', /^\/v1\/checkout\/sessions$/, 'checkout_session_create'],
    ['GET', /^\/v1\/checkout\/sessions$/, 'checkout_session_list'],
    ['GET', /^\/v1\/checkout\/sessions\/[^/]+$/, 'checkout_session_retrieve'],
    ['POST', /^\/v1\/checkout\/sessions\/[^/]+\/expire$/, 'checkout_session_expire'],
    ['GET', /^\/v1\/payouts$/, 'payout_list'],
    ['GET', /^\/v1\/payouts\/[^/]+$/, 'payout_retrieve'],
    ['GET', /^\/v1\/balance_transactions$/, 'balance_transaction_list'],
    ['GET', /^\/v1\/charges\/[^/]+$/, 'charge_retrieve'],
    ['POST', /^\/v1\/accounts$/, 'account_create'],
    ['GET', /^\/v1\/accounts\/[^/]+$/, 'account_retrieve'],
    ['DELETE', /^\/v1\/accounts\/[^/]+$/, 'account_delete'],
    ['POST', /^\/v1\/accounts\/[^/]+\/login_links$/, 'account_login_link_create'],
    ['POST', /^\/v1\/account_links$/, 'account_link_create'],
];

/** Records each SDK HTTP attempt through response headers, before retrying or decoding. */
export function stripeHttpClient(): Stripe.HttpClient {
    const client =
        STAMHOOFD.environment === 'test'
            ? Stripe.createFetchHttpClient(passthroughFetch)
            : Stripe.createNodeHttpClient();

    return {
        getClientName: () => client.getClientName(),
        async makeRequest(...args) {
            const [, , path, method] = args;
            const pathname = path.split('?', 1)[0];
            const operation =
                operations.find(([verb, route]) => method === verb && route.test(pathname))?.[2] ??
                'other';
            const finish = startPaymentProviderRequest('stripe', operation);
            try {
                const response = await client.makeRequest(...args);
                finish?.(paymentProviderHttpOutcome(response.getStatusCode()));
                return response;
            } catch (error) {
                finish?.(paymentProviderTransportOutcome(error));
                throw error;
            }
        },
    };
}
