import { BuckarooSettings, MollieOnboarding, MollieStatus, Organization, OrganizationPrivateMetaData, PaymentConfiguration, PaymentMethod, PrivatePaymentConfiguration, StripeAccount, StripeMetaData } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import MollieAccountWarningBox from './MollieAccountWarningBox.vue';

function renderBox({ fullAccess = true, onboarding, buckaroo = false, onOpen, config, privateConfig, stripeAccounts }: { fullAccess?: boolean; onboarding: MollieOnboarding | null; buckaroo?: boolean; onOpen?: () => void; config?: PaymentConfiguration; privateConfig?: PrivatePaymentConfiguration; stripeAccounts?: StripeAccount[] }) {
    const organization = Organization.create({
        privateMeta: OrganizationPrivateMetaData.create({
            mollieOnboarding: onboarding,
            buckarooSettings: buckaroo ? BuckarooSettings.create({}) : null,
        }),
    });

    return render(MollieAccountWarningBox, {
        props: { onOpen, config, privateConfig, stripeAccounts },
        global: {
            provide: {
                $context: {
                    organization,
                    auth: { hasFullAccess: () => fullAccess },
                },
            },
            config: {
                globalProperties: { $t: (globalThis as any).$t } as any,
            },
        },
    });
}

const healthy = { canReceivePayments: true, canReceiveSettlements: true, status: MollieStatus.Completed };

test.each([
    ['payments are blocked', { ...healthy, canReceivePayments: false, status: MollieStatus.NeedsData }, 'warning-box', 'Je kan nog geen online betalingen ontvangen via Mollie. Kijk na'],
    ['payments are blocked during the review', { ...healthy, canReceivePayments: false, canReceiveSettlements: false, status: MollieStatus.InReview }, 'warning-box', 'Je kan nog geen online betalingen ontvangen via Mollie. Mollie kijkt'],
    ['settlements are blocked', { ...healthy, canReceiveSettlements: false, status: MollieStatus.NeedsData }, 'warning-box', 'Je kan nog geen uitbetalingen ontvangen van Mollie. Kijk na'],
    ['settlements are blocked during the review', { ...healthy, canReceiveSettlements: false, status: MollieStatus.InReview }, 'warning-box', 'Je kan nog geen uitbetalingen ontvangen van Mollie. Mollie kijkt'],
    ['Mollie needs data', { ...healthy, status: MollieStatus.NeedsData }, 'warning-box', 'Mollie is gekoppeld, maar je moet nog enkele gegevens aanvullen.'],
    ['Mollie reviews the data', { ...healthy, status: MollieStatus.InReview }, 'info-box', 'Jouw gegevens worden nagekeken door onze betaalpartner (Mollie).'],
    ['permissions are missing', { ...healthy, missingScopes: ['balances.read'] }, 'warning-box', 'extra toegang nodig tot jouw Mollie-account'],
])('A full administrator sees one warning that opens the payment accounts when %s', async (_, onboarding, boxClass, text) => {
    const onOpen = vi.fn();
    const screen = renderBox({ onboarding: MollieOnboarding.create(onboarding), onOpen });

    const boxes = screen.container.querySelectorAll('p');
    expect(boxes).toHaveLength(1);
    expect(boxes[0].classList.contains(boxClass)).toBe(true);
    expect(boxes[0].textContent).toContain(text);

    await screen.getByRole('button').click();
    expect(onOpen).toHaveBeenCalledOnce();
});

test('During the review the button only offers to look at the account', async () => {
    const screen = renderBox({ onboarding: MollieOnboarding.create({ ...healthy, canReceivePayments: false, status: MollieStatus.InReview }) });
    await expect.element(screen.getByRole('button', { name: 'Bekijken' })).toBeVisible();
});

test('When data is needed the button offers to check the account', async () => {
    const screen = renderBox({ onboarding: MollieOnboarding.create({ ...healthy, canReceivePayments: false, status: MollieStatus.NeedsData }) });
    await expect.element(screen.getByRole('button', { name: 'Nakijken' })).toBeVisible();
});

test('Nothing is shown for a Mollie account without problems', () => {
    for (const fullAccess of [true, false]) {
        const screen = renderBox({ fullAccess, onboarding: MollieOnboarding.create(healthy) });
        expect(screen.container.querySelector('p')).toBeNull();
    }
});

test('Other administrators see nothing when Mollie works during a review', () => {
    const screen = renderBox({ fullAccess: false, onboarding: MollieOnboarding.create({ ...healthy, status: MollieStatus.InReview }) });
    expect(screen.container.querySelector('p')).toBeNull();
});

test('Nothing is shown when Mollie is not connected', () => {
    const screen = renderBox({ onboarding: null });
    expect(screen.container.querySelector('p')).toBeNull();
});

test.each([
    ['payments are blocked', { ...healthy, canReceivePayments: false, canReceiveSettlements: false, status: MollieStatus.NeedsData, missingScopes: ['balances.read'] }, 'geen online betalingen ontvangen via Mollie. Vraag een hoofdbeheerder'],
    ['settlements are blocked', { ...healthy, canReceiveSettlements: false, status: MollieStatus.NeedsData }, 'geen uitbetalingen ontvangen van Mollie. Vraag een hoofdbeheerder'],
    ['Mollie needs data', { ...healthy, status: MollieStatus.NeedsData }, 'Mollie heeft nog gegevens nodig. Vraag een hoofdbeheerder'],
    ['permissions are missing', { ...healthy, missingScopes: ['balances.read'] }, 'Mollie moet opnieuw gekoppeld worden. Vraag een hoofdbeheerder'],
])('Other administrators see one warning that they cannot open when %s', (_, onboarding, text) => {
    const onOpen = vi.fn();
    const screen = renderBox({ fullAccess: false, onboarding: MollieOnboarding.create(onboarding), onOpen });

    const boxes = screen.container.querySelectorAll('p');
    expect(boxes).toHaveLength(1);
    expect(boxes[0].textContent).toContain(text);
    expect(boxes[0].querySelector('button')).toBeNull();

    boxes[0].click();
    expect(onOpen).not.toHaveBeenCalled();
});

test('Nothing is shown when Buckaroo replaces Mollie', () => {
    const screen = renderBox({
        buckaroo: true,
        onboarding: MollieOnboarding.create({ ...healthy, canReceivePayments: false }),
    });
    expect(screen.container.querySelector('p')).toBeNull();
});

const stripeAccount = StripeAccount.create({
    id: 'stripe-account',
    accountId: 'acct_test',
    meta: StripeMetaData.create({
        charges_enabled: true,
        capabilities: new Map([['bancontact_payments', 'active'], ['ideal_payments', 'inactive']]),
    }),
});

test.each([
    ['a payment method of Mollie is enabled', [PaymentMethod.Transfer, PaymentMethod.Bancontact], null, [], 1],
    ['only offline payment methods are enabled', [PaymentMethod.Transfer, PaymentMethod.PointOfSale], null, [], 0],
    ['only Payconiq is enabled', [PaymentMethod.Payconiq], null, [], 0],
    ['Stripe does all payments', [PaymentMethod.Bancontact], 'stripe-account', [stripeAccount], 0],
    ['Stripe can not do one of the payment methods', [PaymentMethod.Bancontact, PaymentMethod.iDEAL], 'stripe-account', [stripeAccount], 1],
    ['the Stripe account is deleted', [PaymentMethod.Bancontact], 'stripe-account', [], 1],
    ['the Stripe accounts are still loading', [PaymentMethod.iDEAL], 'stripe-account', undefined, 0],
])('With a payment configuration, the warning depends on it: %s', (_, paymentMethods, stripeAccountId, stripeAccounts, count) => {
    const screen = renderBox({
        onboarding: MollieOnboarding.create({ ...healthy, status: MollieStatus.NeedsData }),
        config: PaymentConfiguration.create({ paymentMethods }),
        privateConfig: PrivatePaymentConfiguration.create({ stripeAccountId }),
        stripeAccounts,
    });
    expect(screen.container.querySelectorAll('p')).toHaveLength(count);
});
