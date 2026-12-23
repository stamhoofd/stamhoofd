import { MollieOnboarding, MollieStatus, Organization, OrganizationPrivateMetaData, PaymentConfiguration, PaymentMethod, PrivatePaymentConfiguration, StripeAccount, StripeMetaData } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import PaymentAccountWarningBox from './PaymentAccountWarningBox.vue';

test('Shows the problem of Mollie for a payment method that the selected Stripe account does not have', async () => {
    const account = StripeAccount.create({
        id: 'stripe-account',
        accountId: 'acct_test',
        meta: StripeMetaData.create({ charges_enabled: true, payouts_enabled: true, capabilities: new Map([['bancontact_payments', 'active']]) }),
    });
    const organization = Organization.create({
        privateMeta: OrganizationPrivateMetaData.create({ mollieOnboarding: MollieOnboarding.create({ canReceivePayments: false, canReceiveSettlements: false, status: MollieStatus.NeedsData }) }),
    });
    const renderMethods = (paymentMethods: PaymentMethod[]) => render(PaymentAccountWarningBox, {
        props: {
            config: PaymentConfiguration.create({ paymentMethods }),
            privateConfig: PrivatePaymentConfiguration.create({ stripeAccountId: account.id }),
        },
        global: {
            provide: {
                $context: {
                    organization,
                    auth: { hasFullAccess: () => true },
                    authenticatedServer: { request: vi.fn().mockResolvedValue({ data: [account] }) },
                },
            },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });

    const withIdeal = renderMethods([PaymentMethod.Bancontact, PaymentMethod.iDEAL]);
    await expect.poll(() => withIdeal.container.textContent).toContain('Je kan nog geen online betalingen ontvangen via Mollie.');

    const withoutIdeal = renderMethods([PaymentMethod.Bancontact]);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(withoutIdeal.container.querySelector('p')).toBeNull();
});
