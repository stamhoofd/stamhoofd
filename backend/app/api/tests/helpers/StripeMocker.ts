import { Request } from '@stamhoofd/node-endpoints';
import { StripeAccount } from '@stamhoofd/models';
import nock from 'nock';
import qs from 'qs';
import { v4 as uuidv4 } from 'uuid';

import { StripeWebookEndpoint } from '../../src/endpoints/global/payments/StripeWebhookEndpoint.js';
import { StripeHelper } from '../../src/helpers/StripeHelper.js';
import { testServer } from './TestServer.js';
import { resetNock } from './resetNock.js';

export type PaymentIntent = {
    id: string;
    return_url?: string;
    /** In cents */
    application_fee_amount?: number;
};

/**
 * Loose Stripe API object: the mocker serves back exactly what a test built, so only the id is
 * mandatory.
 */
export type StripeObject = { id: string } & Record<string, any>;

export class StripeMocker {
    paymentIntents: PaymentIntent[] = [];
    charges: StripeObject[] = [];
    payouts: StripeObject[] = [];
    balanceTransactions: StripeObject[] = [];
    checkoutSessions: StripeObject[] = [];
    /** How many times an account was retrieved from Stripe. */
    accountRetrievals = 0;
    /** What Stripe returns for an account id, on top of the default account. */
    accountChanges = new Map<string, Record<string, unknown>>();
    /** The capabilities that Stripe lists for an account id. Null for an error. */
    capabilities = new Map<string, StripeObject[] | null>();
    /** The balance of a connected account in cents. */
    balances = new Map<string, { available?: number; pending?: number }>();
    /** What we sent to Stripe for every new account, also when Stripe refused it. */
    createdAccounts: Record<string, any>[] = [];
    /** Refuses a new account when it returns an error, in the format of Stripe. */
    refuseAccount: (data: Record<string, any>) => Record<string, unknown> | undefined = () =>
        undefined;
    /** What we sent to Stripe for every person of an account, also when Stripe refused it. */
    createdPersons: Record<string, any>[] = [];
    /** Refuses a person when it returns an error, in the format of Stripe. */
    refusePerson: (data: Record<string, any>) => Record<string, unknown> | undefined = () =>
        undefined;
    /** Stripe answers with an unexpected error from this person on. */
    failingPerson: number | null = null;
    /** Refuses a change of an account when it returns an error, in the format of Stripe. */
    refuseUpdate: () => Record<string, unknown> | undefined = () => undefined;
    /** What we sent to Stripe for every change of an existing account. */
    updatedAccounts: Record<string, any>[] = [];
    /** Every name we sent to Stripe, also when Stripe refused it. */
    sentDisplayNames: string[] = [];
    /** The status that Stripe refuses a new name with, such as 404 for an account that was just created. */
    refuseDisplayName: number | null = null;
    /** The ids of application fees that another platform charged. */
    otherApplicationFees = new Set<string>();
    /** The charges of an account that disconnected our platform can't be loaded anymore. */
    disconnectedAccounts = new Set<string>();
    #forceFailure = false;

    // Lookups by id, so a mocker with thousands of objects (load tests) stays fast
    #paymentIntentsById = new Map<string, PaymentIntent>();
    #chargesById = new Map<string, StripeObject>();

    reset() {
        this.#paymentIntentsById.clear();
        this.#chargesById.clear();
        this.paymentIntents = [];
        this.charges = [];
        this.payouts = [];
        this.balanceTransactions = [];
        this.checkoutSessions = [];
        this.accountRetrievals = 0;
        this.accountChanges.clear();
        this.capabilities.clear();
        this.balances.clear();
        this.createdAccounts = [];
        this.refuseAccount = () => undefined;
        this.createdPersons = [];
        this.refusePerson = () => undefined;
        this.failingPerson = null;
        this.refuseUpdate = () => undefined;
        this.updatedAccounts = [];
        this.sentDisplayNames = [];
        this.refuseDisplayName = null;
        this.disconnectedAccounts.clear();
        this.otherApplicationFees.clear();
        this.#forceFailure = false;
    }

    forceFailure() {
        this.#forceFailure = true;
    }

    /**
     * `latencyMs` delays every Stripe response, to simulate the duration of real API calls.
     */
    start({ latencyMs = 0 }: { latencyMs?: number } = {}) {
        if (!STAMHOOFD.STRIPE_SECRET_KEY || !STAMHOOFD.STRIPE_SECRET_KEY.startsWith('sk_test_')) {
            throw new Error(
                'Invalid STRIPE_SECRET_KEY. Even in test mode it should start with sk_test_',
            );
        }

        const mocker = this;
        nock('https://api.stripe.com')
            .persist()
            .get(/v1\/.*/)
            .delay(latencyMs)
            // A regular function: nock exposes the intercepted request (and its Stripe-Account
            // header) on `this`
            .reply(function (uri) {
                const stripeAccount =
                    (this.req.headers['stripe-account'] as string | undefined) ?? null;
                return mocker.#handleGet(uri, stripeAccount);
            });

        nock('https://api.stripe.com')
            .persist()
            .post(/v1\/.*/)
            .delay(latencyMs)
            .reply((uri, body: string) => {
                const [match, resource] = uri.match(/\/?v1\/(\w+)(?:\/(\w+)){0,2}/) || [null];

                if (!match) {
                    return [500];
                }

                if (this.#forceFailure) {
                    return [400];
                }

                if (resource === 'payment_methods') {
                    // Ignore: this is just creating a saved payment method for Bancontact/iDEAL
                    return [
                        200,
                        {
                            object: 'payment_method',
                            id: this.createId('pm'),
                        },
                    ];
                }

                if (resource === 'payment_intents') {
                    return this.#createPaymentIntent(body);
                }

                if (resource === 'accounts' && uri.endsWith('/login_links')) {
                    return [
                        200,
                        {
                            object: 'login_link',
                            url: 'https://connect.stripe.com/express/test',
                        },
                    ];
                }

                if (resource === 'accounts' && uri.endsWith('/accounts')) {
                    const data = this.decodeBody(body) as Record<string, any>;
                    this.createdAccounts.push(data);
                    const error = this.refuseAccount(data);
                    if (error) {
                        return [400, { error: { type: 'invalid_request_error', ...error } }];
                    }

                    // A new account has no data yet
                    const id = this.createId('acct');
                    this.accountChanges.set(id, {
                        type: data.type,
                        details_submitted: false,
                        charges_enabled: false,
                        payouts_enabled: false,
                    });
                    return [200, { ...defaultBlobData, id, ...this.accountChanges.get(id) }];
                }

                if (resource === 'accounts' && uri.endsWith('/persons')) {
                    const data = this.decodeBody(body) as Record<string, any>;
                    this.createdPersons.push(data);
                    if (
                        this.failingPerson !== null &&
                        this.createdPersons.length >= this.failingPerson
                    ) {
                        return [500, { error: { type: 'api_error' } }];
                    }
                    const error = this.refusePerson(data);
                    if (error) {
                        return [400, { error: { type: 'invalid_request_error', ...error } }];
                    }
                    return [200, { object: 'person', id: this.createId('person') }];
                }

                const accountId = uri.match(/\/v1\/accounts\/(\w+)$/)?.[1];
                if (accountId) {
                    return this.#updateAccount(accountId, body);
                }

                if (resource === 'account_links') {
                    return [
                        200,
                        {
                            object: 'account_link',
                            url: 'https://connect.stripe.com/setup/test',
                        },
                    ];
                }

                return [500];
            });

        nock('https://api.stripe.com')
            .persist()
            .post(/^\/v2\/core\/accounts\/\w+$/)
            .delay(latencyMs)
            .reply((uri, body) => {
                const { display_name } = body as { display_name: string };
                this.sentDisplayNames.push(display_name);
                if (this.refuseDisplayName) {
                    return [this.refuseDisplayName, { error: { code: 'refused' } }];
                }
                const id = uri.split('/').at(-1)!;
                this.accountChanges.set(id, {
                    ...this.accountChanges.get(id),
                    settings: { dashboard: { display_name } },
                });
                return [200, { object: 'v2.core.account', id, display_name }];
            });

        nock('https://api.stripe.com')
            .persist()
            .delete(/v1\/accounts\/\w+/)
            .delay(latencyMs)
            .reply((uri) => [200, { object: 'account', id: uri.split('/').at(-1), deleted: true }]);
    }

    clear() {
        this.#paymentIntentsById.clear();
        this.#chargesById.clear();
        this.paymentIntents = [];
        this.charges = [];
        this.payouts = [];
        this.balanceTransactions = [];
        this.checkoutSessions = [];
    }

    createId(prefix: string) {
        return prefix + '_' + uuidv4().replaceAll('-', '');
    }

    #handleGet(uri: string, stripeAccount: string | null) {
        const [match, resource, id] = uri.match(/\/?v1\/(\w+)(?:\/(\w+)){0,2}/) || [null];

        if (!match) {
            return [500];
        }

        const query = this.decodeBody(uri.split('?')[1] ?? '') as Record<string, any>;

        if (resource === 'payment_intents') {
            return this.#getPaymentIntent(id);
        }

        if (resource === 'application_fees') {
            return this.otherApplicationFees.has(id)
                ? [404, { error: { type: 'invalid_request_error', code: 'resource_missing' } }]
                : [200, { id, object: 'application_fee' }];
        }

        if (resource === 'charges') {
            return this.#getCharge(id, stripeAccount);
        }

        if (resource === 'accounts' && id === 'capabilities') {
            const capabilities = this.capabilities.get(uri.split('/').at(-2)!);
            if (capabilities === null) {
                return [400, { error: { type: 'invalid_request_error' } }];
            }
            return this.#list(capabilities ?? [], uri);
        }

        if (resource === 'balance') {
            const balance = this.balances.get(stripeAccount ?? '');
            return [
                200,
                {
                    object: 'balance',
                    available: [{ amount: balance?.available ?? 0, currency: 'eur' }],
                    pending: [{ amount: balance?.pending ?? 0, currency: 'eur' }],
                },
            ];
        }

        if (resource === 'accounts') {
            this.accountRetrievals++;
            return [200, { ...defaultBlobData, id, ...this.accountChanges.get(id) }];
        }

        if (resource === 'payouts') {
            return this.#listPayouts(id, query, stripeAccount);
        }

        if (resource === 'balance_transactions') {
            return this.#listBalanceTransactions(query, stripeAccount);
        }

        if (resource === 'checkout' && id === 'sessions') {
            return this.#listCheckoutSessions(query, stripeAccount);
        }

        return [500];
    }

    /**
     * Pages like the real API does, so the SDK's auto-pagination is actually exercised: a payout
     * with more transactions than one page is the normal case in production.
     */
    #list(data: StripeObject[], url: string, query: Record<string, any> = {}) {
        let page = data;

        if (query.starting_after) {
            const index = page.findIndex((item) => item.id === query.starting_after);
            page = index === -1 ? [] : page.slice(index + 1);
        }

        const limit = query.limit ? parseInt(String(query.limit)) : 10;
        const hasMore = page.length > limit;

        return [200, { object: 'list', data: page.slice(0, limit), has_more: hasMore, url }];
    }

    #listPayouts(id: string | undefined, query: Record<string, any>, stripeAccount: string | null) {
        let data = this.payouts.filter((p) => (p.stripeAccount ?? null) === stripeAccount);

        if (id) {
            const payout = data.find((p) => p.id === id);
            return payout ? [200, payout] : [404];
        }

        if (query.status) {
            data = data.filter((p) => p.status === query.status);
        }
        if (query.arrival_date?.gte !== undefined) {
            data = data.filter((p) => p.arrival_date >= query.arrival_date.gte);
        }
        if (query.arrival_date?.lte !== undefined) {
            data = data.filter((p) => p.arrival_date <= query.arrival_date.lte);
        }
        return this.#list(data, '/v1/payouts', query);
    }

    #listBalanceTransactions(query: Record<string, any>, stripeAccount: string | null) {
        let data = this.balanceTransactions.filter(
            (t) => (t.stripeAccount ?? null) === stripeAccount,
        );

        if (query.payout) {
            data = data.filter((t) => t.payout === query.payout);
        }
        if (query.type) {
            data = data.filter((t) => t.type === query.type);
        }
        if (query.created?.gte !== undefined) {
            data = data.filter((t) => t.created >= query.created.gte);
        }
        if (query.created?.lte !== undefined) {
            data = data.filter((t) => t.created <= query.created.lte);
        }
        return this.#list(data, '/v1/balance_transactions', query);
    }

    #listCheckoutSessions(query: Record<string, any>, stripeAccount: string | null) {
        let data = this.checkoutSessions.filter((s) => (s.stripeAccount ?? null) === stripeAccount);

        if (query.payment_intent) {
            data = data.filter((s) => s.payment_intent === query.payment_intent);
        }
        return this.#list(data, '/v1/checkout/sessions', query);
    }

    /**
     * Amounts are in Stripe cents, like the real API.
     */
    createPayout(
        data: {
            amount: number;
            arrivalDate: Date;
            status?: string;
            statementDescriptor?: string;
            stripeAccount?: string | null;
        } & Record<string, any>,
    ): StripeObject {
        const { arrivalDate, statementDescriptor, stripeAccount, ...rest } = data;
        const payout: StripeObject = {
            id: this.createId('po'),
            object: 'payout',
            status: 'paid',
            // Stripe only reports the transactions of a payout it finished reconciling, and never
            // for manual payouts
            reconciliation_status: 'completed',
            automatic: true,
            currency: 'eur',
            created: Math.floor(arrivalDate.getTime() / 1000),
            arrival_date: Math.floor(arrivalDate.getTime() / 1000),
            statement_descriptor: statementDescriptor ?? 'STAMHOOFD',
            stripeAccount: stripeAccount ?? null,
            ...rest,
        };
        this.payouts.push(payout);
        return payout;
    }

    /**
     * The `payout` field links the transaction to a payout, `stripeAccount` scopes it to a
     * connected account (null = platform account). Sources are served exactly as passed, so tests
     * control the expansions.
     */
    createBalanceTransaction(
        data: {
            type: string;
            amount: number;
            created: Date;
            payout?: string | null;
            stripeAccount?: string | null;
            fee?: number;
            source?: unknown;
        } & Record<string, any>,
    ): StripeObject {
        const { created, payout, stripeAccount, ...rest } = data;
        const feeDetails = (rest.fee_details ?? []) as { amount: number }[];

        const transaction: StripeObject = {
            id: this.createId('txn'),
            object: 'balance_transaction',
            currency: 'eur',
            fee_details: [],
            created: Math.floor(created.getTime() / 1000),
            payout: payout ?? null,
            stripeAccount: stripeAccount ?? null,
            ...rest,
            // Stripe guarantees these: fee is the sum of its details, net is what the balance
            // actually moved. Deriving them keeps fixtures from describing impossible transactions
            fee: feeDetails.reduce((total, detail) => total + detail.amount, 0),
            net: data.amount - feeDetails.reduce((total, detail) => total + detail.amount, 0),
        };
        this.balanceTransactions.push(transaction);
        return transaction;
    }

    /**
     * An expanded ApplicationFee object, used as the source of application_fee transactions and as
     * charge.application_fee expansions.
     */
    createApplicationFee(
        data: {
            amount: number;
            account: string;
            originatingTransaction?: StripeObject | null;
            charge?: StripeObject | null;
        } & Record<string, any>,
    ): StripeObject {
        const { account, originatingTransaction, charge, ...rest } = data;
        return {
            id: this.createId('fee'),
            object: 'application_fee',
            account,
            originating_transaction: originatingTransaction ?? null,
            charge: charge ?? null,
            ...rest,
        };
    }

    createChargeObject(data: Record<string, any> = {}): StripeObject {
        const charge: StripeObject = {
            id: this.createId('ch'),
            object: 'charge',
            metadata: {},
            ...data,
        };
        this.charges.push(charge);
        this.#chargesById.set(charge.id, charge);
        return charge;
    }

    createCheckoutSession(data: { paymentIntent: string } & Record<string, any>): StripeObject {
        const { paymentIntent, ...rest } = data;
        const session: StripeObject = {
            id: this.createId('cs'),
            object: 'checkout.session',
            payment_intent: paymentIntent,
            ...rest,
        };
        this.checkoutSessions.push(session);
        return session;
    }

    /**
     * Stripe only lists the capabilities that are requested. It activates new ones later.
     */
    #updateAccount(id: string, body: string) {
        const data = this.decodeBody(body) as {
            capabilities?: Record<string, { requested: boolean }>;
        };
        this.updatedAccounts.push(data);
        const error = this.refuseUpdate();
        if (error) {
            return [400, { error: { type: 'invalid_request_error', ...error } }];
        }
        const { capabilities = {} } = data;
        const account = { ...defaultBlobData, id, ...this.accountChanges.get(id) };
        const updated: Record<string, string> = { ...account.capabilities };
        for (const [capability, { requested }] of Object.entries(capabilities)) {
            if (requested) {
                updated[capability] ??= 'inactive';
            } else {
                delete updated[capability];
            }
        }
        this.accountChanges.set(id, { ...this.accountChanges.get(id), capabilities: updated });
        return [200, { ...account, capabilities: updated }];
    }

    #getPaymentIntent(id: string) {
        const intent = this.#paymentIntentsById.get(id);
        if (!intent) {
            return [404];
        }
        return [200, intent];
    }

    #getCharge(id: string, stripeAccount: string | null) {
        if (stripeAccount && this.disconnectedAccounts.has(stripeAccount)) {
            return [403, { error: { type: 'invalid_request_error', code: 'account_invalid' } }];
        }
        const charge = this.#chargesById.get(id);
        if (!charge || (charge.stripeAccount ?? null) !== stripeAccount) {
            return [404, { error: { type: 'invalid_request_error', code: 'resource_missing' } }];
        }
        return [200, charge];
    }

    #createPaymentIntent(body: string) {
        const decoded = this.decodeBody(body) as {
            return_url?: string;
            application_fee_amount?: number;
        };
        const intent = {
            object: 'payment_intent',
            id: this.createId('pi'),
            status: 'requires_action',
            return_url: decoded.return_url,
            application_fee_amount: decoded.application_fee_amount,
            next_action: {
                redirect_to_url: {
                    url: 'https://paymenturl',
                },
            },
        };
        this.paymentIntents.push(intent);
        this.#paymentIntentsById.set(intent.id, intent);
        return [200, intent];
    }

    getLastIntent(): PaymentIntent {
        return this.paymentIntents[this.paymentIntents.length - 1];
    }

    async succeedPayment(intent) {
        await this.#sendWebhook(this.markIntentSucceeded(intent));
    }

    /**
     * Marks the intent as paid at Stripe and returns the webhook event Stripe would send for it.
     */
    markIntentSucceeded(intent): { [key: string]: unknown } {
        const charge = {
            id: this.createId('ch'),
            payment_method_details: {
                bancontact: {
                    iban_last4: 1234,
                    verified_name: 'John Doe',
                },
            },
        };

        this.charges.push(charge);
        this.#chargesById.set(charge.id, charge);

        intent.status = 'succeeded';
        intent.latest_charge = charge.id;

        return {
            id: this.createId('wh'),
            type: 'payment_intent.succeeded',
            data: {
                object: intent,
            },
        };
    }

    async failPayment(intent) {
        intent.status = 'canceled';

        await this.#sendWebhook({
            type: 'payment_intent.payment_failed',
            data: {
                object: intent,
            },
        });
    }

    async #sendWebhook(payload: { [key: string]: unknown }) {
        payload.id ??= this.createId('wh');

        const stripe = StripeHelper.getInstance();
        const endpoint = new StripeWebookEndpoint();

        const r = Request.buildJson('POST', '/stripe/webhooks', undefined, payload);
        const secret = payload.account
            ? STAMHOOFD.STRIPE_CONNECT_ENDPOINT_SECRET
            : STAMHOOFD.STRIPE_ENDPOINT_SECRET;

        if (!secret) {
            throw new Error('No stripe secret set in env');
        }

        r.headers['stripe-signature'] = stripe.webhooks.generateTestHeaderString({
            payload: await r.body,
            secret: secret,
        });
        await testServer.test(endpoint, r);
    }

    decodeBody(body: string) {
        return qs.parse(body, {
            allowPrototypes: true,
            decoder(value: unknown) {
                // Convert numbers to numbers and bools to bools
                if (typeof value === 'string' && /^(?:\d+|\d*\.\d+)$/.test(value)) {
                    return parseFloat(value);
                }

                const keywords = {
                    true: true,
                    false: false,
                    null: null,
                };
                if (typeof value === 'string' && value in keywords) {
                    return keywords[value];
                }

                if (typeof value === 'string') {
                    return decodeURIComponent(value);
                }

                return value;
            },
        });
    }

    async createStripeAccount(
        organizationId: string,
        type: 'express' | 'standard' = 'express',
    ): Promise<StripeAccount> {
        const account = new StripeAccount();
        account.organizationId = organizationId;
        account.accountId = this.createId('acct');
        account.setMetaFromStripeAccount({ ...defaultBlobData, type });
        await account.save();
        return account;
    }

    stop() {
        resetNock();
    }
}

const defaultBlobData = {
    business_profile: {
        annual_revenue: null,
        estimated_worker_count: null,
        mcc: '8641',
        name: 'Demo vereniging',
        support_address: null,
        support_email: null,
        support_phone: null,
        support_url: null,
        url: 'www.stamhoofd.be',
    },
    capabilities: {
        bancontact_payments: 'active',
        card_payments: 'active',
        ideal_payments: 'active',
        transfers: 'active',
    },
    charges_enabled: true,
    country: 'BE',
    created: 0,
    default_currency: 'eur',
    details_submitted: true,
    email: 'tests@stamhoofd.be',
    external_accounts: {
        data: [
            {
                account: 'acct_test',
                account_holder_name: null,
                account_holder_type: null,
                account_type: null,
                available_payout_methods: ['standard'],
                bank_name: 'KBC BANK NV',
                country: 'BE',
                currency: 'eur',
                default_for_currency: true,
                fingerprint: 'xxxxxxxxxxxx',
                future_requirements: {
                    currently_due: [],
                    errors: [],
                    past_due: [],
                    pending_verification: [],
                },
                id: 'ba_xxxxxxxxxxx',
                last4: '1111',
                metadata: {},
                object: 'bank_account',
                requirements: {
                    currently_due: [],
                    errors: [],
                    past_due: [],
                    pending_verification: [],
                },
                routing_number: 'KREDBEBB',
                status: 'new',
            },
        ],
        has_more: false,
        object: 'list',
        total_count: 1,
        url: '/v1/accounts/acct_test/external_accounts',
    },
    future_requirements: {
        alternatives: [],
        current_deadline: null,
        currently_due: [],
        disabled_reason: null,
        errors: [],
        eventually_due: [],
        past_due: [],
        pending_verification: [],
    },
    id: 'acct_text',
    login_links: {
        data: [],
        has_more: false,
        object: 'list',
        total_count: 0,
        url: '/v1/accounts/acct_test/login_links',
    },
    metadata: {},
    object: 'account',
    payouts_enabled: true,
    requirements: {
        alternatives: [],
        current_deadline: null,
        currently_due: [],
        disabled_reason: null,
        errors: [],
        eventually_due: [],
        past_due: [],
        pending_verification: [],
    },
    settings: {
        bacs_debit_payments: {
            display_name: null,
            service_user_number: null,
        },
        branding: {
            icon: 'file_test',
            logo: null,
            primary_color: '#000000',
            secondary_color: '#000000',
        },
        card_issuing: {
            tos_acceptance: {
                date: null,
                ip: null,
            },
        },
        card_payments: {
            decline_on: {
                avs_failure: false,
                cvc_failure: false,
            },
            statement_descriptor_prefix: null,
            statement_descriptor_prefix_kana: null,
            statement_descriptor_prefix_kanji: null,
        },
        dashboard: {
            display_name: 'Stamhoofd',
            timezone: 'Etc/UTC',
        },
        invoices: {
            default_account_tax_ids: null,
        },
        payments: {
            statement_descriptor: 'WWW.STAMHOOFD.BE',
            statement_descriptor_kana: null,
            statement_descriptor_kanji: null,
        },
        payouts: {
            debit_negative_balances: true,
            schedule: {
                delay_days: 7,
                interval: 'weekly',
                weekly_anchor: 'monday',
            },
            statement_descriptor: null,
        },
        sepa_debit_payments: {},
    },
    tos_acceptance: {
        date: 0,
    },
    type: 'express',
};
