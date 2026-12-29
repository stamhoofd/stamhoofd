import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import {
    Order,
    OrderResponse,
    Payment,
    PaymentGeneral,
    PaymentProvider,
    PaymentStatus,
    RegisterResponse,
} from '@stamhoofd/structures';
import { withApplicationMetrics } from '../../tests/helpers/collectApplicationMetrics.js';
import { recordRegistrationCheckout, recordWebshopCheckout } from './CheckoutMetrics.js';
import type { CheckoutFlow, CheckoutOutcome } from './CheckoutMetrics.js';

class Checkout {
    @recordWebshopCheckout
    webshop(work: () => Promise<{ body: OrderResponse }>): Promise<{ body: OrderResponse }> {
        return work();
    }

    @recordRegistrationCheckout
    registration(
        work: () => Promise<{ body: RegisterResponse }>,
    ): Promise<{ body: RegisterResponse }> {
        return work();
    }
}
const checkout = new Checkout();

async function expectCheckout(
    flow: CheckoutFlow,
    outcome: CheckoutOutcome,
    submit: () => Promise<void>,
): Promise<void> {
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
    [new Payment(), null, 'pending_payment'],
    [new Payment(), new Date(), 'completed'],
] as const)(
    'records webshop checkout with payment %o and validation date %s',
    async (payment, validAt, outcome) => {
        const response = {
            body: Object.assign(new OrderResponse(), {
                order: Object.assign(new Order(), { payment, validAt }),
            }),
        };
        await expectCheckout('webshop', outcome, async () => {
            expect(await checkout.webshop(async () => response)).toBe(response);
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
    const response = {
        body: Object.assign(new RegisterResponse(), {
            payment: payment && Object.assign(new PaymentGeneral(), payment),
        }),
    };
    await expectCheckout('registration', outcome, async () => {
        expect(await checkout.registration(async () => response)).toBe(response);
    });
});

const rejection = new SimpleError({ code: 'changed_price', message: 'price changed' });
const providerError = new SimpleError({ code: 'buckaroo_error', message: 'payment failed' });
it.each([
    ['registration', rejection, 'rejected'],
    ['webshop', new SimpleError({ code: 'payment_failed', message: 'declined' }), 'rejected'],
    ['webshop', new SimpleErrors(rejection), 'rejected'],
    ['registration', new SimpleErrors(rejection, providerError), 'technical_failure'],
    ['webshop', new SimpleError({ code: '', message: 'missing profile' }), 'technical_failure'],
    [
        'webshop',
        new SimpleError({ code: 'not_configured', message: 'Stripe' }),
        'technical_failure',
    ],
    [
        'registration',
        new SimpleError({ code: 'payment_provider_not_configured', message: 'provider' }),
        'technical_failure',
    ],
    [
        'webshop',
        new SimpleError({ code: 'payment_provider_unavailable', message: 'provider' }),
        'technical_failure',
    ],
    [
        'registration',
        new SimpleError({ code: 'internal', message: 'error', statusCode: 500 }),
        'technical_failure',
    ],
    ['webshop', providerError, 'technical_failure'],
    ['registration', new Error('unexpected'), 'technical_failure'],
] as const)('records %s failure %o as %s and rethrows it', async (flow, error, outcome) => {
    await expectCheckout(flow, outcome, async () => {
        const work = () => Promise.reject(error);
        const result =
            flow === 'registration' ? checkout.registration(work) : checkout.webshop(work);
        await expect(result).rejects.toBe(error);
    });
});
