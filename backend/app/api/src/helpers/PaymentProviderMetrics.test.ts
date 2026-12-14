import type { Attributes } from '@opentelemetry/api';
import { DataPointType } from '@opentelemetry/sdk-metrics';
import type { MetricData } from '@opentelemetry/sdk-metrics';
import { startPaymentProviderRequest } from '@stamhoofd/models/helpers/paymentProviderRequest.js';
import {
    BuckarooPayment,
    MollieToken,
    Organization,
    OrganizationFactory,
    PayconiqPayment,
    Payment,
} from '@stamhoofd/models';
import { PayconiqAccount, PaymentMethod } from '@stamhoofd/structures';
import axios from 'axios';
import nock from 'nock';
import { withApplicationMetrics } from '../../tests/helpers/collectApplicationMetrics.js';
import { MollieService } from '../services/MollieService.js';
import { BuckarooHelper } from './BuckarooHelper.js';
import { measurePaymentProviderRequest } from './PaymentProviderMetrics.js';
import { StripeSettlementSync } from './StripeSettlementSync.js';

/** Read attempt counts and their complete label sets from a single scrape. */
async function collectAttempts(
    collect: () => Promise<MetricData[]>,
): Promise<{ attributes: Attributes; count: number }[]> {
    const metric = (await collect()).find(
        ({ descriptor }) => descriptor.name === 'stamhoofd.payment.provider.request.duration',
    );
    if (!metric) return [];
    expect(metric.descriptor.unit).toBe('ms');
    if (metric.dataPointType !== DataPointType.HISTOGRAM) {
        throw new Error('Expected an outbound payment request duration histogram');
    }
    return metric.dataPoints.map(({ attributes, value }) => {
        expect(value.sum).toBeGreaterThanOrEqual(0);
        return { attributes, count: value.count };
    });
}

afterEach(() => {
    vi.restoreAllMocks();
});

it('counts a timeout once even when the request subsequently emits another error', async () => {
    await withApplicationMetrics(async (collect) => {
        const finish = startPaymentProviderRequest('payconiq');
        finish?.('timeout');
        finish?.('transport_error');
        expect(await collectAttempts(collect)).toEqual([
            { attributes: { provider: 'payconiq', outcome: 'timeout' }, count: 1 },
        ]);
    });
});

it('groups rejected Axios responses across URLs without recording paths or setup errors', async () => {
    const provider = nock('https://api.mollie.com')
        .get('/v2/settlements')
        .reply(429)
        .get('/v2/settlements/private-id/payments')
        .reply(429);
    await withApplicationMetrics(async (collect) => {
        for (const path of ['/v2/settlements', '/v2/settlements/private-id/payments']) {
            await expect(
                measurePaymentProviderRequest('mollie', () =>
                    axios.get('https://api.mollie.com' + path),
                ),
            ).rejects.toMatchObject({ response: { status: 429 } });
        }
        provider.done();
        const error = new axios.AxiosError('Invalid configuration');
        await expect(
            measurePaymentProviderRequest('mollie', () => Promise.reject(error)),
        ).rejects.toBe(error);
        expect(await collectAttempts(collect)).toEqual([
            { attributes: { provider: 'mollie', outcome: 'rate_limited' }, count: 2 },
        ]);
    });
});

it('records each Stripe settlement retry with fixed attributes', async () => {
    const provider = nock('https://api.stripe.com')
        .get('/v1/payouts/po_private_id')
        .reply(503, { error: { message: 'private upstream error' } })
        .get('/v1/payouts/po_private_id')
        .reply(404, { error: { message: 'private missing payout' } });

    await withApplicationMetrics(async (collect) => {
        const sync = new StripeSettlementSync({ secretKey: 'sk_test_provider_metrics' });
        await expect(sync.syncPayoutById('po_private_id')).rejects.toMatchObject({
            statusCode: 404,
        });
        provider.done();
        const attempts = await collectAttempts(collect);
        expect(attempts).toEqual(
            expect.arrayContaining([
                {
                    attributes: {
                        provider: 'stripe',
                        outcome: 'server_error',
                    },
                    count: 1,
                },
                {
                    attributes: {
                        provider: 'stripe',
                        outcome: 'client_error',
                    },
                    count: 1,
                },
            ]),
        );
        expect(attempts).toHaveLength(2);
    });
});

it('measures a Mollie SDK request separately from native token refresh', async () => {
    const provider = nock('https://api.mollie.com')
        .post('/oauth2/tokens')
        .reply(200, { access_token: 'access_fixture', refresh_token: 'private-refresh' })
        .get('/v2/payments/tr_private_id')
        .query(true)
        .reply(429, { status: 429, title: 'private rate limit' });
    const organization = await new OrganizationFactory({}).create();
    const token = new MollieToken();
    token.expiresOn = new Date(Date.now() - 60_000);
    token.organizationId = organization.id;
    token.accessToken = 'expired-access';
    token.refreshToken = 'private-old-refresh';
    await token.save();

    await withApplicationMetrics(async (collect) => {
        const service = await MollieService.create({ sellingOrganization: organization });
        if (!service) throw new Error('Expected a Mollie service');
        await expect(
            service.client.payments.get(
                { paymentId: 'tr_private_id' },
                { retries: { strategy: 'none' } },
            ),
        ).rejects.toBeDefined();
        provider.done();
        expect(await collectAttempts(collect)).toEqual([
            {
                attributes: { provider: 'mollie', outcome: 'success' },
                count: 1,
            },
            {
                attributes: {
                    provider: 'mollie',
                    outcome: 'rate_limited',
                },
                count: 1,
            },
        ]);
    });
});

it('records a native request timeout without including the error or the resource path', async () => {
    const provider = nock('https://api.mollie.com')
        .get('/v2/private-resource')
        .replyWithError(Object.assign(new Error('private transport error'), { code: 'ETIMEDOUT' }));
    const token = new MollieToken();
    token.expiresOn = new Date(Date.now() + 60_000);
    token.accessToken = 'private-token';

    await withApplicationMetrics(async (collect) => {
        await expect(token.authRequest('GET', '/v2/private-resource')).rejects.toMatchObject({
            code: 'ETIMEDOUT',
        });
        provider.done();
        expect(await collectAttempts(collect)).toEqual([
            {
                attributes: {
                    provider: 'mollie',
                    outcome: 'timeout',
                },
                count: 1,
            },
        ]);
    });
});

it('keeps a successful Buckaroo call successful when saving its local payment fails', async () => {
    const provider = nock('https://testcheckout.buckaroo.nl')
        .post('/json/Transaction')
        .reply(200, {
            Key: 'private-transaction',
            Status: { Code: { Code: '790' } },
        });
    const helper = new BuckarooHelper('private-merchant', 'private-secret', true);
    const payment = new Payment();
    payment.id = 'private-payment';
    payment.price = 10000;
    payment.method = PaymentMethod.iDEAL;
    vi.spyOn(BuckarooPayment, 'where').mockResolvedValue([]);
    vi.spyOn(BuckarooPayment.prototype, 'save').mockRejectedValue(
        new Error('local database failure'),
    );

    await withApplicationMetrics(async (collect) => {
        await expect(helper.getStatus(payment)).rejects.toThrow('Failed to find Buckaroo payment');
        expect(await collectAttempts(collect)).toEqual([]);

        const url = 'https://example.invalid/private';
        await expect(
            helper.createPayment(payment, '192.0.2.1', 'private description', url, url),
        ).rejects.toMatchObject({ code: 'buckaroo_error' });
        provider.done();
        expect(await collectAttempts(collect)).toEqual([
            {
                attributes: {
                    provider: 'buckaroo',
                    outcome: 'success',
                },
                count: 1,
            },
        ]);
    });
});

it('records a Payconiq 204 cancellation only when credentials allow a request', async () => {
    const organization = new Organization();
    const payment = new PayconiqPayment();
    payment.payconiqId = 'private-payconiq-id';
    organization.privateMeta.useTestPayments = true;

    await withApplicationMetrics(async (collect) => {
        await expect(payment.cancel(organization)).rejects.toThrow('Payconiq API key missing');
        expect(await collectAttempts(collect)).toEqual([]);

        organization.privateMeta.payconiqAccounts = [
            PayconiqAccount.create({ apiKey: 'private-key' }),
        ];
        await expect(payment.cancel(organization)).resolves.toBe(true);
        expect(await collectAttempts(collect)).toEqual([
            {
                attributes: {
                    provider: 'payconiq',
                    outcome: 'success',
                },
                count: 1,
            },
        ]);
    });
});
