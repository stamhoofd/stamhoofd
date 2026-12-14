import { DataPointType } from '@opentelemetry/sdk-metrics';
import type { MetricData } from '@opentelemetry/sdk-metrics';
import { OrganizationFactory, Payment, StripePaymentIntent } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { Request } from '@stamhoofd/node-endpoints';
import type { Response } from '@stamhoofd/node-endpoints';
import { PaymentMethod, PaymentProvider, PaymentStatus } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import Stripe from 'stripe';
import { withApplicationMetrics } from '../../../../tests/helpers/collectApplicationMetrics.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { recordPaymentConfirmation } from '../../../helpers/PaymentMetrics.js';
import { StripeHelper } from '../../../helpers/StripeHelper.js';
import { StripeWebookEndpoint } from './StripeWebhookEndpoint.js';

describe('Stripe webhook and provider confirmation metrics', () => {
    const secret = 'test-webhook-secret';
    const endpoint = new StripeWebookEndpoint();

    beforeEach(() => {
        TestUtils.setEnvironment('STRIPE_SECRET_KEY', 'sk_test_payment_metrics');
        TestUtils.setEnvironment('STRIPE_ENDPOINT_SECRET', secret);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    async function send(
        type: string,
        object: { id: string },
        signingSecret: string | null = secret,
    ): Promise<Response<undefined>> {
        const request = Request.buildJson('POST', '/stripe/webhooks', undefined, {
            id: 'test-webhook-event-id',
            type,
            data: { object },
        });
        if (signingSecret !== null) {
            request.headers['stripe-signature'] = Stripe.webhooks.generateTestHeaderString({
                payload: await request.body,
                secret: signingSecret,
            });
        }
        return await testServer.test(endpoint, request);
    }

    async function createPayment(): Promise<Payment> {
        const organization = await new OrganizationFactory({}).create();
        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = PaymentMethod.Bancontact;
        payment.provider = PaymentProvider.Stripe;
        payment.status = PaymentStatus.Pending;
        payment.price = 10_00;
        payment.createdAt = new Date(Math.floor(Date.now() / 1000) * 1000 - 30_000);
        await payment.save();
        return payment;
    }

    test('a missing API key is a technical failure even for a correctly signed webhook', async () => {
        TestUtils.setEnvironment('STRIPE_SECRET_KEY', '');
        await withApplicationMetrics(async (collect) => {
            await expect(
                send('payment_intent.succeeded', { id: 'test-intent' }),
            ).rejects.toMatchObject({
                code: 'not_configured',
            });
            const outcomes = (await collect()).find(
                (metric) => metric.descriptor.name === 'stamhoofd.payment.stripe_webhook.outcomes',
            );
            expect(outcomes?.dataPoints).toEqual([
                expect.objectContaining({ attributes: { outcome: 'technical_failure' }, value: 1 }),
            ]);
        });
    });

    test('counts bounded outcomes and records confirmation only on the first successful check', async () => {
        await withApplicationMetrics(async (collect) => {
            const payment = await createPayment();
            const object = { id: `test-stripe-intent-${payment.id}` };
            const type = 'payment_intent.succeeded';
            const check = vi
                .spyOn(StripeHelper, 'getStatus')
                .mockRejectedValueOnce(new Error('Provider temporarily unavailable'))
                .mockResolvedValue(PaymentStatus.Succeeded);

            await send('unrecognized-event-name', object);
            await send(type, object);
            for (const signingSecret of [null, 'incorrect-secret']) {
                await expect(send(type, object, signingSecret)).rejects.toMatchObject({
                    code: 'invalid_signature',
                    statusCode: 400,
                });
            }

            const intent = new StripePaymentIntent();
            intent.paymentId = payment.id;
            intent.organizationId = payment.organizationId;
            intent.stripeIntentId = object.id;
            await intent.save();

            await send(type, object);
            await Promise.all([send(type, object), send(type, object)]);
            await send(type, object);

            expect(check).toHaveBeenCalledTimes(2);
            expect((await Payment.getByID(payment.id))?.status).toBe(PaymentStatus.Succeeded);
            const metrics = await collect();
            const outcomes = metrics.find(
                (m) => m.descriptor.name === 'stamhoofd.payment.stripe_webhook.outcomes',
            );
            expect(outcomes?.dataPointType).toBe(DataPointType.SUM);
            expect(
                outcomes?.dataPoints.map(({ attributes, value }) => ({ attributes, value })),
            ).toEqual(
                expect.arrayContaining([
                    { attributes: { outcome: 'ignored' }, value: 1 },
                    { attributes: { outcome: 'missing_local_state' }, value: 1 },
                    { attributes: { outcome: 'invalid_signature' }, value: 2 },
                    { attributes: { outcome: 'technical_failure' }, value: 1 },
                    { attributes: { outcome: 'coalesced' }, value: 1 },
                    { attributes: { outcome: 'handled' }, value: 2 },
                ]),
            );
            expect(outcomes?.dataPoints).toHaveLength(6);

            const confirmation = metrics.find(
                (m) => m.descriptor.name === 'stamhoofd.payment.confirmation.duration',
            );
            if (confirmation?.dataPointType !== DataPointType.HISTOGRAM) {
                throw new Error('Expected a confirmation latency histogram');
            }
            expect(confirmation.dataPoints).toHaveLength(1);
            expect(confirmation.dataPoints[0]).toMatchObject({
                attributes: { provider: PaymentProvider.Stripe },
                value: { count: 1 },
            });
            expect(confirmation.dataPoints[0].value.sum).toBeGreaterThanOrEqual(30);
        });
    });

    test('does not observe an uncommitted or rolled back payment confirmation', async () => {
        await withApplicationMetrics(async (collect) => {
            const payment = await createPayment();
            const confirmations = async (): Promise<MetricData | undefined> =>
                (await collect()).find(
                    (m) => m.descriptor.name === 'stamhoofd.payment.confirmation.duration',
                );
            const saveConfirmation = async (): Promise<void> => {
                const current = await Payment.getByID(payment.id, true);
                current.status = PaymentStatus.Succeeded;
                await current.save();
                await recordPaymentConfirmation(current);
                expect(await confirmations()).toBeUndefined();
            };

            await expect(
                Database.beginTransaction(async () => {
                    await saveConfirmation();
                    throw new Error('Roll back confirmation');
                }),
            ).rejects.toThrow('Roll back confirmation');
            expect(await confirmations()).toBeUndefined();
            expect((await Payment.getByID(payment.id))?.status).toBe(PaymentStatus.Pending);

            await Database.beginTransaction(saveConfirmation);
            expect((await confirmations())?.dataPoints[0]).toMatchObject({ value: { count: 1 } });
        });
    });
});
