import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import { MollieToken } from '@stamhoofd/models';
import { Version } from '@stamhoofd/structures';
import { MollieRequiredScopes } from '@stamhoofd/structures/MollieScopes.js';
import nock from 'nock';
import { v4 as uuidv4 } from 'uuid';

import { ExchangePaymentEndpoint } from '../../src/endpoints/organization/shared/ExchangePaymentEndpoint.js';
import { testServer } from './TestServer.js';
import { resetNock } from './resetNock.js';

/**
 * In-memory representation of a Mollie payment (transaction).
 * Only the fields the backend (MollieService / PaymentService) actually reads are kept.
 */
export type MollieMockPayment = {
    id: string;
    status: 'open' | 'paid' | 'failed' | 'canceled' | 'expired' | 'pending';
    amount: { currency: string; value: string };
    /** The internal Stamhoofd payment id (from metadata.paymentId), used to drive the exchange */
    internalPaymentId: string | null;
    redirectUrl: string | null;
    sequenceType: 'oneoff' | 'first' | 'recurring';
    customerId: string | null;
    mandateId: string | null;
    isCancelable: boolean;
    details: Record<string, unknown> | null;
    description?: string;
    profileId?: string | null;
    createdAt?: string;
};

export type MollieMockMandate = {
    id: string;
    customerId: string;
    status: 'valid' | 'pending' | 'invalid';
    method: 'creditcard' | 'directdebit';
    details: Record<string, unknown>;
    createdAt: string;
};

export type MollieMockChargeback = {
    id: string;
    paymentId: string;
    amount: { currency: string; value: string };
    createdAt: string;
};

export type MollieMockRefund = {
    id: string;
    paymentId: string;
    amount: { currency: string; value: string };
    status: 'queued' | 'pending' | 'canceled' | 'processing' | 'failed' | 'refunded';
    description: string;
    createdAt: string;
    metadata: Record<string, unknown> | null;
};

export type MollieMockSettlement = {
    id: string;
    reference: string;
    status: 'open' | 'pending' | 'paidout' | 'failed';
    amount: { currency: string; value: string };
    createdAt: string;
    /** null for the still-open settlement, a date once it has been paid out */
    settledAt: string | null;
    /** Mollie payment ids (tr_...) settled in this settlement */
    paymentIds: string[];
    /** Mollie refund ids (re_...) settled in this settlement */
    refundIds: string[];
    /** Mollie chargeback ids (chb_...) settled in this settlement */
    chargebackIds: string[];
    /** By year and month, like Mollie's `periods` */
    periods: Record<string, Record<string, { invoiceReference: string | null }>>;
};

export type MollieMockBalanceTransaction = {
    id: string;
    type: string;
    createdAt: string;
    deductions: { currency: string; value: string } | null;
    deductionDetails: { fees?: { currency: string; value: string } } | null;
    resultAmount?: { currency: string; value: string } | null;
    context: Record<string, string> | null;
};

const MOLLIE_CHECKOUT_URL = 'https://molliecheckout/';

/**
 * Mirrors the StripeMocker (tests/helpers/StripeMocker.ts) but for Mollie.
 *
 * The Mollie client sends every API call to https://api.mollie.com, which nock intercepts here.
 *
 * Usage:
 *   const mollieMocker = new MollieMocker();
 *   mollieMocker.start();
 *   await mollieMocker.setupToken(membershipOrganization);
 *   ... drive a checkout in the UI ...
 *   await mollieMocker.succeedPayment(); // marks the last payment paid + creates a mandate
 *   mollieMocker.stop();
 */
export class MollieMocker {
    payments: MollieMockPayment[] = [];
    customers: { id: string }[] = [];
    mandates: MollieMockMandate[] = [];
    chargebacks: MollieMockChargeback[] = [];
    refunds: MollieMockRefund[] = [];
    settlements: MollieMockSettlement[] = [];
    balanceTransactions: MollieMockBalanceTransaction[] = [];

    /**
     * Cap the settlements list page size below the requested limit, to exercise pagination
     * without creating hundreds of settlements.
     */
    settlementsPageSize: number | null = null;

    /**
     * Same, for the balance transactions list.
     */
    balanceTransactionsPageSize: number | null = null;

    /**
     * Pages of the balance transactions list served since the last reset.
     */
    balanceTransactionRequests = 0;

    /**
     * Permissions granted by the OAuth authorization code exchange.
     */
    oauthScopes: string[] = [...MollieRequiredScopes];

    /**
     * Overrides for the primary balance of the connected account.
     */
    primaryBalance: Record<string, unknown> = {};

    /** Overrides of the onboarding status of the connected account. */
    onboarding: Record<string, unknown> = {};

    /** Overrides of the default profile of the connected account. */
    primaryProfile: Record<string, unknown> = {};

    /**
     * Profiles of the connected account besides the default one, as overrides of that one.
     */
    extraProfiles: Record<string, unknown>[] = [];

    /** Resources that answer with a 503, such as 'onboarding' or 'profiles', or 'oauth2' for the tokens. */
    unavailableResources = new Set<string>();

    /** Runs once, before the next answer to a GET request or about a token: for what happens while Mollie is answering. */
    beforeAnswer: (() => Promise<void>) | null = null;

    async #runBeforeAnswer() {
        const { beforeAnswer } = this;
        this.beforeAnswer = null;
        await beforeAnswer?.();
    }

    /** The organization revoked the access: Mollie refuses every request and a refresh of the token. */
    isAccessRevoked = false;

    #forceFailure = false;

    // The SDK validates responses with zod: these links are required on most resources
    #dashboardLink = { href: 'https://www.mollie.com/dashboard', type: 'text/html' };
    #documentationLink = { href: 'https://docs.mollie.com', type: 'text/html' };

    /**
     * A Mollie error body, complete enough for the SDK to parse it as an ErrorResponse.
     */
    #errorBody(status: number, title: string, detail: string, field?: string) {
        return {
            status,
            title,
            detail,
            field,
            _links: { documentation: this.#documentationLink },
        };
    }

    reset() {
        this.payments = [];
        this.customers = [];
        this.mandates = [];
        this.chargebacks = [];
        this.refunds = [];
        this.settlements = [];
        this.balanceTransactions = [];
        this.settlementsPageSize = null;
        this.balanceTransactionsPageSize = null;
        this.balanceTransactionRequests = 0;
        this.oauthScopes = [...MollieRequiredScopes];
        this.primaryBalance = {};
        this.onboarding = {};
        this.primaryProfile = {};
        this.extraProfiles = [];
        this.unavailableResources = new Set();
        this.beforeAnswer = null;
        this.isAccessRevoked = false;
        this.#forceFailure = false;
    }

    /**
     * Make every newly created payment fail immediately when it is exchanged.
     */
    forceFailure() {
        this.#forceFailure = true;
    }

    createId(prefix: string) {
        return prefix + '_' + uuidv4().replaceAll('-', '');
    }

    /**
     * Create a Mollie OAuth token for the selling organization so MollieService.create() works.
     * Without a token, MollieService.create() returns null and no Mollie request is ever made.
     */
    async setupToken(organization: Organization, options: { scopes?: string[] | null } = {}) {
        // Drop any cached token for this organization (the cache survives between tests within a worker)
        MollieToken.knownTokens.delete(organization.id);

        const existing = await MollieToken.where({ organizationId: organization.id });
        const token = existing[0] ?? new MollieToken();
        token.organizationId = organization.id;
        token.accessToken = 'access_test_' + uuidv4().replaceAll('-', '');
        token.refreshToken = 'refresh_test_' + uuidv4().replaceAll('-', '');
        token.scopes = options.scopes === undefined ? [...MollieRequiredScopes] : options.scopes;
        // Far in the future so getAccessToken() never tries to refresh (which would hit the real Mollie OAuth API)
        token.expiresOn = new Date(Date.now() + 1000 * 60 * 60 * 24 * 365);
        await token.save();

        MollieToken.knownTokens.set(organization.id, token);
        return token;
    }

    start() {
        const matcher = /\/v2\/.*/;

        const interceptor = nock('https://api.mollie.com').persist();

        interceptor.get(matcher).reply(async (uri) => {
            await this.#runBeforeAnswer();
            const [status, body] = this.#handle('GET', uri, undefined);
            return [status, body, { 'content-type': 'application/hal+json' }];
        });

        interceptor.post(matcher).reply((uri, body) => {
            const [status, responseBody] = this.#handle('POST', uri, body);
            return [status, responseBody, { 'content-type': 'application/hal+json' }];
        });

        interceptor.delete(matcher).reply((uri, body) => {
            const [status, responseBody] = this.#handle('DELETE', uri, body);
            return [status, responseBody, { 'content-type': 'application/hal+json' }];
        });

        interceptor.delete('/oauth2/tokens').reply(async () => {
            await this.#runBeforeAnswer();
            return [204];
        });

        interceptor.post('/oauth2/tokens').reply(async () => {
            await this.#runBeforeAnswer();
            if (this.unavailableResources.has('oauth2')) {
                return [503, { error: 'unavailable' }, { 'content-type': 'application/json' }];
            }
            if (this.isAccessRevoked) {
                return [400, { error: 'invalid_grant' }, { 'content-type': 'application/json' }];
            }
            return [200, this.#oauthTokens(), { 'content-type': 'application/json' }];
        });
    }

    /**
     * The token exchange of the OAuth connect flow (an authorization code or a refresh token),
     * granting `oauthScopes`.
     */
    #oauthTokens() {
        return {
            access_token: 'access_test_' + uuidv4().replaceAll('-', ''),
            refresh_token: 'refresh_test_' + uuidv4().replaceAll('-', ''),
            expires_in: 3600,
            token_type: 'bearer',
            scope: this.oauthScopes.join(' '),
        };
    }

    stop() {
        resetNock();
    }

    /**
     * Route a request to the correct in-memory handler based on its path.
     * Returns a nock-style [statusCode, body] tuple.
     */
    #handle(method: string, uri: string, body: unknown): [number, unknown?] {
        const path = uri.split('?')[0].replace(/^\/v2\//, '');
        const parts = path.split('/').filter((p) => p.length > 0);
        const decoded = this.#decodeBody(body);

        if (this.isAccessRevoked) {
            return [401, this.#errorBody(401, 'Unauthorized Request', 'Invalid access token')];
        }

        if (this.unavailableResources.has(parts[0])) {
            return [503, this.#errorBody(503, 'Service Unavailable', 'Try again later')];
        }

        // payments
        if (parts[0] === 'payments') {
            if (method === 'POST' && parts.length === 1) {
                return this.#createPayment(decoded);
            }
            if (method === 'GET' && parts.length === 2) {
                return this.#getPayment(parts[1]);
            }
            if (method === 'DELETE' && parts.length === 2) {
                return this.#cancelPayment(parts[1]);
            }
            if (method === 'POST' && parts.length === 3 && parts[2] === 'refunds') {
                return this.#createRefund(parts[1], decoded);
            }
            if (method === 'GET' && parts.length === 4 && parts[2] === 'refunds') {
                return this.#getRefund(parts[1], parts[3]);
            }
        }

        if (parts[0] === 'refunds' && method === 'GET') {
            // The cron iterates newest first (sort desc)
            const sorted = this.refunds
                .slice()
                .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
            return this.#listResource(
                'refunds',
                sorted.map((r) => this.#refundResource(r)),
            );
        }

        // customers + nested mandates
        if (parts[0] === 'customers') {
            if (method === 'POST' && parts.length === 1) {
                return this.#createCustomer(decoded);
            }
            if (method === 'GET' && parts.length === 2) {
                return this.#getCustomer(parts[1]);
            }
            if (parts[2] === 'mandates') {
                if (method === 'GET' && parts.length === 3) {
                    return this.#listMandates(parts[1]);
                }
                if (method === 'DELETE' && parts.length === 4) {
                    return this.#revokeMandate(parts[3]);
                }
            }
        }

        if (parts[0] === 'profiles' && method === 'GET') {
            return this.#listResource('profiles', [
                { ...this.#profile(), ...this.primaryProfile },
                ...this.extraProfiles.map((profile) => ({ ...this.#profile(), ...profile })),
            ]);
        }

        if (parts[0] === 'organizations' && method === 'GET') {
            return [200, this.#organization()];
        }

        if (
            parts[0] === 'balances' &&
            method === 'GET' &&
            parts[1] === 'primary' &&
            parts.length === 2
        ) {
            return [200, this.#primaryBalance()];
        }

        if (parts[0] === 'onboarding' && method === 'GET') {
            return [200, { ...this.#onboarding(), ...this.onboarding }];
        }

        if (parts[0] === 'onboarding' && method === 'POST') {
            return [204];
        }

        if (parts[0] === 'chargebacks' && method === 'GET') {
            return this.#listResource(
                'chargebacks',
                this.chargebacks.map((c) => this.#chargebackResource(c)),
            );
        }

        // balance transactions (drives the transaction fee part of the settlements sync)
        if (
            parts[0] === 'balances' &&
            method === 'GET' &&
            parts.length === 3 &&
            parts[2] === 'transactions'
        ) {
            return this.#listBalanceTransactions(uri);
        }

        // settlements + nested payments/refunds (drives the settlements sync)
        if (parts[0] === 'settlements' && method === 'GET') {
            if (parts.length === 1) {
                return this.#listSettlements(uri);
            }
            const settlement = this.settlements.find((s) => s.id === parts[1]);
            if (settlement && parts.length === 3 && parts[2] === 'payments') {
                const items = this.payments.filter((p) => settlement.paymentIds.includes(p.id));
                return this.#listResource(
                    'payments',
                    items.map((p) => this.#paymentResource(p)),
                );
            }
            if (settlement && parts.length === 3 && parts[2] === 'refunds') {
                const items = this.refunds.filter((r) => settlement.refundIds.includes(r.id));
                return this.#listResource(
                    'refunds',
                    items.map((r) => this.#refundResource(r)),
                );
            }
            if (settlement && parts.length === 3 && parts[2] === 'chargebacks') {
                const items = this.chargebacks.filter((c) =>
                    settlement.chargebackIds.includes(c.id),
                );
                return this.#listResource(
                    'chargebacks',
                    items.map((c) => this.#chargebackResource(c)),
                );
            }
        }

        console.error('MollieMocker: unhandled request', method, uri);
        return [500, { detail: 'MollieMocker: unhandled request ' + method + ' ' + uri }];
    }

    // ---- Payments ---------------------------------------------------------

    #createPayment(body: Record<string, any>): [number, unknown] {
        const id = this.createId('tr');
        const payment: MollieMockPayment = {
            id,
            status: 'open',
            amount: body.amount ?? { currency: 'EUR', value: '0.00' },
            // The webshop checkout (PlaceOrderEndpoint) uses the 'payment' metadata key,
            // other flows (MollieService.createPayment) use 'paymentId'
            internalPaymentId: body.metadata?.paymentId ?? body.metadata?.payment ?? null,
            redirectUrl: body.redirectUrl ?? null,
            sequenceType: body.sequenceType ?? 'oneoff',
            customerId: body.customerId ?? null,
            mandateId: body.mandateId ?? null,
            isCancelable: true,
            details: null,
            description: body.description ?? '',
            profileId: body.profileId ?? null,
            createdAt: new Date().toISOString(),
        };
        this.payments.push(payment);
        return [201, this.#paymentResource(payment)];
    }

    #getPayment(id: string): [number, unknown] {
        const payment = this.payments.find((p) => p.id === id);
        if (!payment) {
            return [404, this.#errorBody(404, 'Not Found', 'No payment exists with token ' + id)];
        }
        return [200, this.#paymentResource(payment)];
    }

    #cancelPayment(id: string): [number, unknown] {
        const payment = this.payments.find((p) => p.id === id);
        if (!payment) {
            return [404, this.#errorBody(404, 'Not Found', 'No payment exists with token ' + id)];
        }
        payment.status = 'canceled';
        return [200, this.#paymentResource(payment)];
    }

    #paymentResource(payment: MollieMockPayment) {
        return {
            resource: 'payment',
            id: payment.id,
            mode: 'test',
            status: payment.status,
            isCancelable: payment.isCancelable,
            amount: payment.amount,
            sequenceType: payment.sequenceType,
            customerId: payment.customerId ?? undefined,
            mandateId: payment.mandateId ?? undefined,
            details: payment.details ?? undefined,
            metadata: payment.internalPaymentId
                ? { paymentId: payment.internalPaymentId }
                : undefined,
            description: payment.description ?? '',
            profileId: payment.profileId ?? 'pfl_test',
            createdAt: payment.createdAt ?? new Date().toISOString(),
            _links: {
                self: {
                    href: 'https://api.mollie.com/v2/payments/' + payment.id,
                    type: 'application/hal+json',
                },
                checkout: { href: MOLLIE_CHECKOUT_URL, type: 'text/html' },
                dashboard: this.#dashboardLink,
                documentation: this.#documentationLink,
            },
        };
    }

    // ---- Customers --------------------------------------------------------

    #createCustomer(body: Record<string, any>): [number, unknown] {
        const id = this.createId('cst');
        this.customers.push({ id });
        return [201, this.#customerResource(id, body)];
    }

    #getCustomer(id: string): [number, unknown] {
        // Always return a valid test-mode customer (mirrors a real, previously created customer)
        if (!this.customers.find((c) => c.id === id)) {
            this.customers.push({ id });
        }
        return [200, this.#customerResource(id, {})];
    }

    #customerResource(id: string, body: Record<string, any>) {
        return {
            resource: 'customer',
            id,
            mode: 'test',
            name: body.name ?? 'Test',
            email: body.email ?? null,
            locale: null,
            metadata: body.metadata ?? null,
            createdAt: new Date().toISOString(),
            _links: {
                self: {
                    href: 'https://api.mollie.com/v2/customers/' + id,
                    type: 'application/hal+json',
                },
                dashboard: this.#dashboardLink,
                documentation: this.#documentationLink,
            },
        };
    }

    // ---- Mandates ---------------------------------------------------------

    /**
     * Register a (valid) mandate for a customer, simulating a saved card (or bank account).
     */
    addMandate(options: {
        customerId: string;
        method?: MollieMockMandate['method'];
        cardNumber?: string;
        cardLabel?: string;
        cardHolder?: string;
    }): MollieMockMandate {
        const mandate: MollieMockMandate = {
            id: this.createId('mdt'),
            customerId: options.customerId,
            status: 'valid',
            method: options.method ?? 'creditcard',
            details:
                options.method === 'directdebit'
                    ? {
                          consumerName: 'John Doe',
                          consumerAccount: 'BE71096123456769',
                          consumerBic: 'GKCCBEBB',
                      }
                    : {
                          cardHolder: options.cardHolder ?? 'John Doe',
                          cardNumber: options.cardNumber ?? '1234',
                          cardLabel: options.cardLabel ?? 'Visa',
                          cardExpiryDate: '2030-12-31',
                      },
            createdAt: new Date().toISOString(),
        };
        this.mandates.push(mandate);
        return mandate;
    }

    #listMandates(customerId: string): [number, unknown] {
        const mandates = this.mandates
            .filter((m) => m.customerId === customerId)
            .map((m) => this.#mandateResource(m));
        return this.#listResource('mandates', mandates);
    }

    #revokeMandate(mandateId: string): [number, unknown] {
        this.mandates = this.mandates.filter((m) => m.id !== mandateId);
        return [204, undefined];
    }

    #mandateResource(mandate: MollieMockMandate) {
        return {
            resource: 'mandate',
            id: mandate.id,
            mode: 'test',
            status: mandate.status,
            method: mandate.method,
            details: mandate.details,
            customerId: mandate.customerId,
            mandateReference: null,
            signatureDate: mandate.createdAt.substring(0, 10),
            createdAt: mandate.createdAt,
            _links: {
                self: {
                    href:
                        'https://api.mollie.com/v2/customers/' +
                        mandate.customerId +
                        '/mandates/' +
                        mandate.id,
                    type: 'application/hal+json',
                },
                customer: {
                    href: 'https://api.mollie.com/v2/customers/' + mandate.customerId,
                    type: 'application/hal+json',
                },
                documentation: this.#documentationLink,
            },
        };
    }

    // ---- Profiles / onboarding -------------------------------------------

    #profile() {
        const id = 'pfl_test';
        return {
            resource: 'profile',
            id,
            mode: 'test',
            name: 'Stamhoofd',
            website: 'https://www.stamhoofd.be',
            email: 'hallo@stamhoofd.be',
            phone: '+32499999999',
            businessCategory: 'SOCIAL_ASSOCIATIONS',
            status: 'verified',
            createdAt: new Date().toISOString(),
            _links: {
                self: {
                    href: 'https://api.mollie.com/v2/profiles/' + id,
                    type: 'application/hal+json',
                },
                dashboard: this.#dashboardLink,
                documentation: this.#documentationLink,
            },
        };
    }

    #organization() {
        return {
            resource: 'organization',
            id: 'org_1234567',
            name: 'Demovereniging',
            email: 'hallo@stamhoofd.be',
            locale: 'nl_BE',
            _links: { documentation: this.#documentationLink },
        };
    }

    #primaryBalance() {
        return {
            resource: 'balance',
            id: 'bal_test',
            mode: 'live',
            createdAt: new Date().toISOString(),
            currency: 'EUR',
            description: 'Primary balance',
            status: 'active',
            transferDestination: { type: 'bank-account', bankAccount: 'BE68539007547034' },
            availableAmount: { currency: 'EUR', value: '0.00' },
            pendingAmount: { currency: 'EUR', value: '0.00' },
            _links: { documentation: this.#documentationLink },
            ...this.primaryBalance,
        };
    }

    #onboarding() {
        return {
            resource: 'onboarding',
            name: 'Stamhoofd',
            status: 'completed',
            canReceivePayments: true,
            canReceiveSettlements: true,
            signedUpAt: new Date().toISOString(),
            _links: {
                self: {
                    href: 'https://api.mollie.com/v2/onboarding/me',
                    type: 'application/hal+json',
                },
            },
        };
    }

    // ---- Chargebacks ------------------------------------------------------

    /**
     * Register a chargeback for a (succeeded) Mollie payment. Used to drive the mollie-chargebacks cron.
     * The amount must equal the original payment price (PaymentService.registerChargeback enforces this).
     */
    createChargeback(payment: MollieMockPayment): MollieMockChargeback {
        const chargeback: MollieMockChargeback = {
            id: this.createId('chb'),
            paymentId: payment.id,
            amount: payment.amount,
            createdAt: new Date().toISOString(),
        };
        this.chargebacks.push(chargeback);
        return chargeback;
    }

    #chargebackResource(chargeback: MollieMockChargeback) {
        return {
            resource: 'chargeback',
            id: chargeback.id,
            amount: chargeback.amount,
            paymentId: chargeback.paymentId,
            createdAt: chargeback.createdAt,
            _links: {
                self: {
                    href:
                        'https://api.mollie.com/v2/payments/' +
                        chargeback.paymentId +
                        '/chargebacks/' +
                        chargeback.id,
                    type: 'application/hal+json',
                },
                payment: {
                    href: 'https://api.mollie.com/v2/payments/' + chargeback.paymentId,
                    type: 'application/hal+json',
                },
                documentation: this.#documentationLink,
            },
        };
    }

    // ---- Refunds ----------------------------------------------------------

    /**
     * The remaining refundable amount for a payment (in euro), like Mollie's amountRemaining.
     */
    getRemainingAmount(payment: MollieMockPayment): number {
        const refunded = this.refunds
            .filter(
                (r) =>
                    r.paymentId === payment.id && r.status !== 'canceled' && r.status !== 'failed',
            )
            .reduce((total, r) => total + parseFloat(r.amount.value), 0);
        return parseFloat(payment.amount.value) - refunded;
    }

    /**
     * Handle POST /payments/:id/refunds like Mollie: refuse refunds on unpaid payments and
     * refunds that are higher than the remaining refundable amount.
     */
    #createRefund(paymentId: string, body: Record<string, any>): [number, unknown] {
        const payment = this.payments.find((p) => p.id === paymentId);
        if (!payment) {
            return [
                404,
                this.#errorBody(404, 'Not Found', 'No payment exists with token ' + paymentId),
            ];
        }

        if (payment.status !== 'paid') {
            return [
                422,
                this.#errorBody(
                    422,
                    'Unprocessable Entity',
                    'The payment is not paid; you can only refund paid payments',
                ),
            ];
        }

        const value = parseFloat(String(body.amount?.value ?? '0'));
        if (!(value > 0)) {
            return [
                422,
                this.#errorBody(422, 'Unprocessable Entity', 'The amount is invalid', 'amount'),
            ];
        }

        if (value > this.getRemainingAmount(payment) + 0.000001) {
            return [
                422,
                this.#errorBody(
                    422,
                    'Unprocessable Entity',
                    'The amount is higher than the remaining payment amount',
                    'amount',
                ),
            ];
        }

        const refund: MollieMockRefund = {
            id: this.createId('re'),
            paymentId: payment.id,
            amount: body.amount,
            status: 'pending',
            description: body.description ?? '',
            createdAt: new Date().toISOString(),
            metadata: body.metadata ?? null,
        };
        this.refunds.push(refund);
        return [201, this.#refundResource(refund)];
    }

    #getRefund(paymentId: string, refundId: string): [number, unknown] {
        const refund = this.refunds.find((r) => r.id === refundId && r.paymentId === paymentId);
        if (!refund) {
            return [
                404,
                this.#errorBody(404, 'Not Found', 'No refund exists with token ' + refundId),
            ];
        }
        return [200, this.#refundResource(refund)];
    }

    /**
     * Register a refund directly (simulating a refund created in the Mollie dashboard).
     * Used to drive the mollie-refunds cron.
     */
    createRefund(
        payment: MollieMockPayment,
        options: {
            value?: string;
            status?: MollieMockRefund['status'];
            createdAt?: Date;
            metadata?: Record<string, unknown>;
        } = {},
    ): MollieMockRefund {
        const refund: MollieMockRefund = {
            id: this.createId('re'),
            paymentId: payment.id,
            amount: {
                currency: payment.amount.currency,
                value: options.value ?? payment.amount.value,
            },
            status: options.status ?? 'pending',
            description: '',
            createdAt: (options.createdAt ?? new Date()).toISOString(),
            metadata: options.metadata ?? null,
        };
        this.refunds.push(refund);
        return refund;
    }

    /**
     * Mark a refund as executed by Mollie and trigger the webhook of the original payment
     * (like Mollie does when the status of a refund changes).
     */
    async settleRefund(refund: MollieMockRefund = this.refunds[this.refunds.length - 1]) {
        refund.status = 'refunded';
        await this.#exchangeRefund(refund);
    }

    /**
     * Mark a refund as failed at Mollie (e.g. the bank refused the transfer) and trigger the
     * webhook of the original payment.
     */
    async failRefund(refund: MollieMockRefund = this.refunds[this.refunds.length - 1]) {
        refund.status = 'failed';
        await this.#exchangeRefund(refund);
    }

    async #exchangeRefund(refund: MollieMockRefund) {
        const payment = this.payments.find((p) => p.id === refund.paymentId);
        if (payment) {
            await this.#exchange(payment);
        }
    }

    #refundResource(refund: MollieMockRefund) {
        return {
            resource: 'refund',
            id: refund.id,
            mode: 'test',
            amount: refund.amount,
            status: refund.status,
            description: refund.description,
            paymentId: refund.paymentId,
            createdAt: refund.createdAt,
            metadata: refund.metadata ?? null,
            _links: {
                self: {
                    href:
                        'https://api.mollie.com/v2/payments/' +
                        refund.paymentId +
                        '/refunds/' +
                        refund.id,
                    type: 'application/hal+json',
                },
                payment: {
                    href: 'https://api.mollie.com/v2/payments/' + refund.paymentId,
                    type: 'application/hal+json',
                },
                documentation: this.#documentationLink,
            },
        };
    }

    // ---- Settlements ------------------------------------------------------

    /**
     * Register a settled (paid out) settlement that groups the given payments and refunds.
     * Used to drive the MollieSettlementSync walk.
     */
    createSettlement(
        options: {
            payments?: MollieMockPayment[];
            refunds?: MollieMockRefund[];
            chargebacks?: MollieMockChargeback[];
            value?: string;
            settledAt?: Date;
            periods?: MollieMockSettlement['periods'];
        } = {},
    ): MollieMockSettlement {
        const settlement: MollieMockSettlement = {
            id: this.createId('stl'),
            reference:
                '1234567.' + (this.settlements.length + 1).toString().padStart(4, '0') + '.01',
            status: 'paidout',
            amount: { currency: 'EUR', value: options.value ?? '0.00' },
            createdAt: new Date().toISOString(),
            settledAt: (options.settledAt ?? new Date()).toISOString(),
            paymentIds: (options.payments ?? []).map((p) => p.id),
            refundIds: (options.refunds ?? []).map((r) => r.id),
            chargebackIds: (options.chargebacks ?? []).map((c) => c.id),
            periods: options.periods ?? {},
        };
        this.settlements.push(settlement);
        return settlement;
    }

    /**
     * Mollie lists settlements newest-first, with the open settlement (settledAt null) on top;
     * the sync relies on this to stop at the first settlement before its window. Pagination works
     * like Mollie's: `from` is the id of the first settlement of the page, and the `next` link
     * points at the first settlement of the following page.
     */
    #listSettlements(uri: string): [number, unknown] {
        const query = new URLSearchParams(uri.split('?')[1] ?? '');

        const sorted = this.settlements.slice().sort((a, b) => {
            if (a.settledAt === null || b.settledAt === null) {
                if (a.settledAt === b.settledAt) {
                    return 0;
                }
                return a.settledAt === null ? -1 : 1;
            }
            return new Date(b.settledAt).getTime() - new Date(a.settledAt).getTime();
        });

        const requestedLimit = parseInt(query.get('limit') ?? '250');
        const limit = Math.min(requestedLimit, this.settlementsPageSize ?? requestedLimit);

        const from = query.get('from');
        const startIndex = from ? sorted.findIndex((s) => s.id === from) : 0;
        if (startIndex === -1) {
            return [
                404,
                this.#errorBody(404, 'Not Found', 'No settlement exists with token ' + from),
            ];
        }

        const page = sorted.slice(startIndex, startIndex + limit);
        const nextItem = sorted[startIndex + limit];

        return this.#listResource(
            'settlements',
            page.map((s) => this.#settlementResource(s)),
            {
                next: nextItem
                    ? 'https://api.mollie.com/v2/settlements?limit=' +
                      requestedLimit +
                      '&from=' +
                      nextItem.id
                    : null,
            },
        );
    }

    #settlementResource(settlement: MollieMockSettlement) {
        return {
            resource: 'settlement',
            id: settlement.id,
            reference: settlement.reference,
            status: settlement.status,
            amount: settlement.amount,
            createdAt: settlement.createdAt,
            settledAt: settlement.settledAt ?? null,
            periods: settlement.periods,
            _links: {
                self: {
                    href: 'https://api.mollie.com/v2/settlements/' + settlement.id,
                    type: 'application/hal+json',
                },
            },
        };
    }

    // ---- Balance transactions ---------------------------------------------

    /**
     * Register the balance transaction of a payment, refund or chargeback, carrying the fee Mollie
     * deducted for it. `fee` and `deductions` are positive euro values, stored negated like Mollie
     * reports them. Pass only `deductions` for a transaction without the deductionDetails breakdown.
     */
    createBalanceTransaction(options: {
        type: 'payment' | 'refund' | 'chargeback';
        entryId: string;
        fee?: string;
        deductions?: string;
        createdAt?: Date;
    }): MollieMockBalanceTransaction {
        const contextKey =
            options.type === 'payment'
                ? 'paymentId'
                : options.type === 'refund'
                  ? 'refundId'
                  : 'chargebackId';
        const deductions = options.deductions ?? options.fee;

        const transaction: MollieMockBalanceTransaction = {
            id: this.createId('baltr'),
            type: options.type,
            createdAt: (options.createdAt ?? new Date()).toISOString(),
            deductions: deductions ? { currency: 'EUR', value: '-' + deductions } : null,
            deductionDetails: options.fee
                ? { fees: { currency: 'EUR', value: '-' + options.fee } }
                : null,
            context: { [contextKey]: options.entryId },
        };
        this.balanceTransactions.push(transaction);
        return transaction;
    }

    /**
     * Register a balance transaction that is not about one payment, such as a payout
     * (outgoing-transfer) or a commission. `value` is the signed effect on the balance.
     */
    createBalanceMovement(options: {
        type: string;
        value: string;
        context?: Record<string, string>;
        createdAt: Date;
    }): MollieMockBalanceTransaction {
        const transaction: MollieMockBalanceTransaction = {
            id: this.createId('baltr'),
            type: options.type,
            createdAt: options.createdAt.toISOString(),
            deductions: null,
            deductionDetails: null,
            resultAmount: { currency: 'EUR', value: options.value },
            context: options.context ?? null,
        };
        this.balanceTransactions.push(transaction);
        return transaction;
    }

    /**
     * Mollie lists balance transactions newest-first, paginated like the settlements list.
     */
    #listBalanceTransactions(uri: string): [number, unknown] {
        this.balanceTransactionRequests += 1;
        const query = new URLSearchParams(uri.split('?')[1] ?? '');

        const sorted = this.balanceTransactions
            .slice()
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

        const requestedLimit = parseInt(query.get('limit') ?? '250');
        const limit = Math.min(requestedLimit, this.balanceTransactionsPageSize ?? requestedLimit);

        const from = query.get('from');
        const startIndex = from ? sorted.findIndex((t) => t.id === from) : 0;
        if (startIndex === -1) {
            return [
                404,
                this.#errorBody(
                    404,
                    'Not Found',
                    'No balance transaction exists with token ' + from,
                ),
            ];
        }

        const page = sorted.slice(startIndex, startIndex + limit);
        const nextItem = sorted[startIndex + limit];

        return this.#listResource(
            'balance_transactions',
            page.map((t) => this.#balanceTransactionResource(t)),
            {
                next: nextItem
                    ? 'https://api.mollie.com/v2/balances/primary/transactions?limit=' +
                      requestedLimit +
                      '&from=' +
                      nextItem.id
                    : null,
            },
        );
    }

    #balanceTransactionResource(transaction: MollieMockBalanceTransaction) {
        return {
            resource: 'balance-transaction',
            id: transaction.id,
            type: transaction.type,
            createdAt: transaction.createdAt,
            deductions: transaction.deductions,
            deductionDetails: transaction.deductionDetails,
            resultAmount: transaction.resultAmount ?? null,
            context: transaction.context,
        };
    }

    // ---- List helper ------------------------------------------------------

    #listResource(
        binderName: string,
        items: unknown[],
        options: { next?: string | null } = {},
    ): [number, unknown] {
        return [
            200,
            {
                count: items.length,
                _embedded: { [binderName]: items },
                _links: {
                    self: {
                        href: 'https://api.mollie.com/v2/' + binderName,
                        type: 'application/hal+json',
                    },
                    documentation: { href: 'https://docs.mollie.com', type: 'text/html' },
                    next: options.next
                        ? { href: options.next, type: 'application/hal+json' }
                        : null,
                    previous: null,
                },
            },
        ];
    }

    // ---- Driving payment status ------------------------------------------

    getLastPayment(): MollieMockPayment {
        return this.payments[this.payments.length - 1];
    }

    /**
     * Mark a payment as paid. For first/recurring-setup payments this also creates a valid mandate
     * for the payment's customer (simulating Mollie creating the mandate after the first payment),
     * and links it on the payment so the backend stores it as the default mandate.
     *
     * Finally it triggers the payment exchange (like Mollie's webhook) so the backend processes the
     * status change: marking balance items paid, activating packages and saving the default mandate.
     */
    async succeedPayment(
        payment: MollieMockPayment = this.getLastPayment(),
        options: { cardNumber?: string; cardLabel?: string } = {},
    ) {
        if (this.#forceFailure) {
            return this.failPayment(payment);
        }

        payment.status = 'paid';
        payment.isCancelable = false;

        if (payment.sequenceType === 'first' && payment.customerId && !payment.mandateId) {
            const mandate = this.addMandate({
                customerId: payment.customerId,
                cardNumber: options.cardNumber,
                cardLabel: options.cardLabel,
            });
            payment.mandateId = mandate.id;
        }

        const mandate = this.mandates.find((m) => m.id === payment.mandateId);
        if (mandate?.method === 'directdebit') {
            payment.details = mandate.details;
        } else {
            payment.details = {
                cardHolder: 'John Doe',
                cardNumber: options.cardNumber ?? '1234',
                cardLabel: options.cardLabel ?? 'Visa',
            };
        }

        await this.#exchange(payment);
    }

    async failPayment(payment: MollieMockPayment = this.getLastPayment()) {
        payment.status = 'failed';
        payment.isCancelable = false;
        await this.#exchange(payment);
    }

    /**
     * Trigger the payment exchange endpoint (the equivalent of a Mollie webhook), so the backend
     * polls the (now updated) Mollie status and processes it.
     */
    async #exchange(payment: MollieMockPayment) {
        if (!payment.internalPaymentId) {
            return;
        }
        const endpoint = new ExchangePaymentEndpoint();
        const request = Request.buildJson(
            'POST',
            `/v${Version}/payments/${encodeURIComponent(payment.internalPaymentId)}?exchange=true`,
            undefined,
            undefined,
        );
        await testServer.test(endpoint, request);
    }

    #decodeBody(body: unknown): Record<string, any> {
        if (!body) {
            return {};
        }
        if (typeof body === 'string') {
            try {
                return JSON.parse(body);
            } catch {
                return {};
            }
        }
        return body as Record<string, any>;
    }
}
