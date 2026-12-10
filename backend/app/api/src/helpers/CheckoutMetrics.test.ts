import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { PaymentProvider, PaymentStatus } from '@stamhoofd/structures';
import { withApplicationMetrics } from '../../tests/helpers/collectApplicationMetrics.js';
import { recordRegistrationCheckout, recordWebshopCheckout } from './CheckoutMetrics.js';

async function expectCheckout(flow: string, outcome: string, submit: () => Promise<void>) {
    await withApplicationMetrics(async (collect) => {
        await submit();
        const metrics = await collect();
        for (const [name, attributes] of [
            ['attempts', { flow }],
            ['outcomes', { flow, outcome }],
        ] as const) {
            const metric = metrics.find((m) => m.descriptor.name === `stamhoofd.checkout.${name}`);
            expect(metric?.dataPoints).toEqual([expect.objectContaining({ attributes, value: 1 })]);
        }
    });
}

it.each([
    [null, null, 'completed'],
    [{}, null, 'pending_payment'],
    [{}, new Date(), 'completed'],
] as const)(
    'records webshop checkout with payment %o and validation date %s',
    async (payment, validAt, outcome) => {
        const response = {
            body: { order: { payment, validAt } },
        };
        await expectCheckout('webshop', outcome, async () => {
            expect(await recordWebshopCheckout(async () => response)).toBe(response);
        });
    },
);

it.each([
    [null, 'completed'],
    [{ status: PaymentStatus.Created, provider: null }, 'completed'],
    [{ status: PaymentStatus.Created, provider: PaymentProvider.Stripe }, 'pending_payment'],
    [
        {
            status: PaymentStatus.Succeeded,
            provider: PaymentProvider.Stripe,
        },
        'completed',
    ],
    [{ status: PaymentStatus.Failed, provider: null }, 'rejected'],
] as const)('records registration payment %o as %s', async (payment, outcome) => {
    const response = { body: { payment } };
    await expectCheckout('registration', outcome, async () => {
        expect(await recordRegistrationCheckout(async () => response)).toBe(response);
    });
});

const busy = new SimpleError({ code: 'too_busy', message: 'busy' });
const providerError = new SimpleError({ code: 'buckaroo_error', message: 'payment failed' });
it.each([
    ['registration', busy, 'unavailable'],
    ['webshop', busy, 'rejected'],
    ['webshop', new SimpleErrors(busy), 'rejected'],
    ['registration', new SimpleErrors(busy, providerError), 'technical_failure'],
    ['webshop', providerError, 'technical_failure'],
    ['registration', new Error('unexpected'), 'technical_failure'],
] as const)('records %s failure %o as %s and rethrows it', async (flow, error, outcome) => {
    await expectCheckout(flow, outcome, async () => {
        const work = () => Promise.reject(error);
        const result =
            flow === 'registration'
                ? recordRegistrationCheckout(work)
                : recordWebshopCheckout(work);
        await expect(result).rejects.toBe(error);
    });
});
