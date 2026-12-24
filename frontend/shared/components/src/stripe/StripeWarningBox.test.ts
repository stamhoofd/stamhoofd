import { MollieOnboarding, MollieStatus, Organization, OrganizationPrivateMetaData, PaymentConfiguration, PaymentMethod, PrivatePaymentConfiguration, Requirements, StripeAccount, StripeMetaData } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import StripeWarningBox from './StripeWarningBox.vue';

const accountWithDeadline = StripeAccount.create({
    id: 'account-with-deadline',
    accountId: 'acct_test',
    meta: StripeMetaData.create({
        charges_enabled: true,
        payouts_enabled: true,
        requirements: Requirements.create({ current_deadline: 1_800_000_000 }),
    }),
});

function renderBox({ fullAccess, accounts, onOpen, config, privateConfig, organization }: { fullAccess: boolean; accounts: StripeAccount[]; onOpen?: () => void; config?: PaymentConfiguration; privateConfig?: PrivatePaymentConfiguration; organization?: Organization }) {
    const request = vi.fn().mockResolvedValue({ data: accounts });

    const screen = render(StripeWarningBox, {
        props: { onOpen, config, privateConfig },
        global: {
            provide: {
                $context: {
                    organization,
                    auth: { hasFullAccess: () => fullAccess },
                    authenticatedServer: { request },
                },
            },
            config: {
                globalProperties: { $t: (globalThis as any).$t } as any,
            },
        },
    });

    return { screen, request };
}

test('A full administrator sees the warning of a Stripe account and can open the payment accounts', async () => {
    const onOpen = vi.fn();
    const { screen, request } = renderBox({ fullAccess: true, accounts: [accountWithDeadline], onOpen });

    await expect.poll(() => screen.container.querySelector('.error-box')).not.toBeNull();

    await screen.getByRole('button').click();
    expect(onOpen).toHaveBeenCalledOnce();

    // Only the stored accounts are read: opening Start never makes the server call Stripe
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0]).toMatchObject({ method: 'GET', path: '/stripe/accounts' });
});

test('The warning disappears when the account is fixed while the administrator was away', async () => {
    const { screen, request } = renderBox({ fullAccess: true, accounts: [accountWithDeadline] });
    await expect.poll(() => screen.container.querySelector('.error-box')).not.toBeNull();

    request.mockResolvedValue({ data: [] });
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));

    await expect.poll(() => screen.container.querySelector('.error-box')).toBeNull();
});

test('With multiple accounts, the message names the account with the problem', async () => {
    const named = accountWithDeadline.clone();
    named.id = 'named-account';
    named.meta.settings.dashboard.display_name = 'Kampwinkel';
    const { screen, request } = renderBox({ fullAccess: true, accounts: [named, accountWithDeadline] });
    await expect.poll(() => screen.container.querySelectorAll('.error-box').length).toBe(2);
    expect(screen.container.querySelector('.error-box')!.textContent).toContain('Kampwinkel: ');

    request.mockResolvedValue({ data: [named] });
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
    await expect.poll(() => screen.container.querySelectorAll('.error-box').length).toBe(1);
    expect(screen.container.textContent).not.toContain('Kampwinkel');
});

test('With multiple accounts, the message tells which account the organization manages itself', async () => {
    vi.stubGlobal('STAMHOOFD', { ...STAMHOOFD, STRIPE_CONNECT_METHOD: 'express' });
    try {
        const [express, own] = ['express', 'standard'].map((type) => {
            const account = accountWithDeadline.clone();
            account.id = type;
            account.meta.type = type as 'express' | 'standard';
            account.meta.settings.dashboard.display_name = 'Kampwinkel';
            return account;
        });
        const { screen } = renderBox({ fullAccess: true, accounts: [express, own] });
        await expect.poll(() => screen.container.querySelectorAll('.error-box').length).toBe(2);
        const [first, second] = screen.container.querySelectorAll('.error-box');
        expect(first.textContent).toContain('Kampwinkel: ');
        expect(second.textContent).toContain('Kampwinkel (eigen beheer): ');
    } finally {
        vi.unstubAllGlobals();
    }
});

test('Nothing is shown when the Stripe accounts are fine', async () => {
    const healthy = StripeAccount.create({
        id: 'healthy-account',
        accountId: 'acct_test',
        meta: StripeMetaData.create({
            charges_enabled: true,
            payouts_enabled: true,
            capabilities: new Map([['card_payments', 'active'], ['bancontact_payments', 'active'], ['ideal_payments', 'active']]),
        }),
    });
    const { screen, request } = renderBox({ fullAccess: true, accounts: [healthy] });

    await expect.poll(() => request.mock.results[0]?.type).toBe('return');
    await Promise.resolve();
    expect(screen.container.querySelector('p')).toBeNull();
});

test('Other administrators are asked to alert a full administrator, and cannot open the payment accounts', async () => {
    const stopped = accountWithDeadline.clone();
    stopped.id = 'stopped-account';
    stopped.meta.payouts_enabled = false;
    stopped.meta.hadPayoutsEnabled = true;
    const onOpen = vi.fn();
    const { screen } = renderBox({ fullAccess: false, accounts: [accountWithDeadline, stopped], onOpen });

    await expect.poll(() => screen.container.querySelectorAll('.error-box').length).toBe(2);
    const [deadline, payouts] = screen.container.querySelectorAll('p');
    expect(deadline.textContent).toMatch(/De gegevens bij Stripe moeten in orde zijn voor .+\. Vraag een hoofdbeheerder/);
    expect(payouts.textContent).toContain('Uitbetalingen zijn gepauzeerd door Stripe. Vraag een hoofdbeheerder');
    expect(screen.container.querySelector('button')).toBeNull();

    deadline.click();
    expect(onOpen).not.toHaveBeenCalled();
});

test('Other administrators have nothing to ask while Stripe reviews the data', async () => {
    const inReview = StripeAccount.create({
        id: 'account-in-review',
        accountId: 'acct_test',
        meta: StripeMetaData.create({
            charges_enabled: true,
            payouts_enabled: true,
            details_submitted: true,
            requirements: Requirements.create({ pending_verification: ['company.tax_id'] }),
        }),
    });
    const { screen } = renderBox({ fullAccess: false, accounts: [inReview] });

    await expect.poll(() => screen.container.querySelector('.info-box')).not.toBeNull();
    expect(screen.container.textContent).toContain('Stripe kijkt je gegevens na.');
    expect(screen.container.textContent).not.toContain('Vraag een hoofdbeheerder');
});

const accountWithoutIdeal = StripeAccount.create({
    id: 'account-without-ideal',
    accountId: 'acct_test',
    meta: StripeMetaData.create({
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
        capabilities: new Map([['card_payments', 'active'], ['bancontact_payments', 'active'], ['ideal_payments', 'inactive']]),
    }),
});

const accountWithIdealTurnedOff = accountWithoutIdeal.clone();
accountWithIdealTurnedOff.meta.capabilities.delete('ideal_payments');

const accountWithPendingBancontact = accountWithoutIdeal.clone();
accountWithPendingBancontact.meta.capabilities.set('bancontact_payments', 'pending');

test.each([
    ['the payments go through the account', accountWithDeadline, [PaymentMethod.Bancontact], accountWithDeadline.id, 1],
    ['the payments go through another account', accountWithDeadline, [PaymentMethod.Bancontact], 'other-account', 0],
    ['no account is selected', accountWithDeadline, [PaymentMethod.Bancontact], null, 0],
    ['only offline payment methods are enabled', accountWithDeadline, [PaymentMethod.Transfer], accountWithDeadline.id, 0],
    ['the payment method that is not active is enabled', accountWithoutIdeal, [PaymentMethod.iDEAL], accountWithoutIdeal.id, 1],
    ['the payment method that is not active is not enabled', accountWithoutIdeal, [PaymentMethod.Bancontact], accountWithoutIdeal.id, 0],
    ['the payment method that is turned off is enabled', accountWithIdealTurnedOff, [PaymentMethod.iDEAL], accountWithoutIdeal.id, 1],
    ['the payment method that is turned off is not enabled', accountWithIdealTurnedOff, [PaymentMethod.Bancontact], accountWithoutIdeal.id, 0],
    ['the payment method that is still activating is enabled, and the refused one is not', accountWithPendingBancontact, [PaymentMethod.Bancontact], accountWithoutIdeal.id, 1],
])('With a payment configuration, the warning depends on it: %s', async (_, account, paymentMethods, stripeAccountId, count) => {
    const { screen, request } = renderBox({
        fullAccess: true,
        accounts: [account],
        config: PaymentConfiguration.create({ paymentMethods }),
        privateConfig: PrivatePaymentConfiguration.create({ stripeAccountId }),
    });
    await expect.poll(() => request.mock.results[0]?.type).toBe('return');
    await new Promise(resolve => setTimeout(resolve));
    expect(screen.container.querySelectorAll('p')).toHaveLength(count);
    if (!paymentMethods.includes(PaymentMethod.iDEAL)) {
        expect(screen.container.textContent).not.toContain('iDEAL');
    }
});

const deadlineWithoutIdeal = accountWithoutIdeal.clone();
deadlineWithoutIdeal.meta.requirements.current_deadline = 1_800_000_000;
const stoppedWithoutIdeal = accountWithoutIdeal.clone();
stoppedWithoutIdeal.meta.payouts_enabled = false;

test.each([
    ['gives no warning', accountWithoutIdeal, [PaymentMethod.Bancontact, PaymentMethod.iDEAL], true, 0],
    ['gives no warning when it is turned off at Stripe, even if Mollie is not ready', accountWithIdealTurnedOff, [PaymentMethod.Bancontact, PaymentMethod.iDEAL], false, 0],
    ['hides a deadline of Stripe', deadlineWithoutIdeal, [PaymentMethod.Transfer, PaymentMethod.iDEAL], true, 0],
    ['does not hide the deadline of the methods Stripe handles', deadlineWithoutIdeal, [PaymentMethod.Bancontact, PaymentMethod.iDEAL], true, 1],
    ['does not hide that Stripe stopped the account', stoppedWithoutIdeal, [PaymentMethod.iDEAL], true, 1],
])('A payment method that Mollie handles instead %s', async (_, account, paymentMethods, canReceivePayments, count) => {
    const organization = Organization.create({
        privateMeta: OrganizationPrivateMetaData.create({ mollieOnboarding: MollieOnboarding.create({ canReceivePayments, canReceiveSettlements: true, status: MollieStatus.Completed }) }),
    });
    const { screen, request } = renderBox({
        fullAccess: true,
        accounts: [account],
        organization,
        config: PaymentConfiguration.create({ paymentMethods }),
        privateConfig: PrivatePaymentConfiguration.create({ stripeAccountId: account.id }),
    });
    await expect.poll(() => request.mock.results[0]?.type).toBe('return');
    await new Promise(resolve => setTimeout(resolve));
    expect(screen.container.querySelectorAll('p')).toHaveLength(count);
});
