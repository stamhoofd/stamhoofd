import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { AdministrationFeeSettings, Organization, OrganizationPrivateMetaData, PaymentConfiguration, PaymentMethod, Platform, PrivatePaymentConfiguration } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import EditPaymentMethodsBox from './EditPaymentMethodsBox.vue';

beforeEach(() => {
    vi.stubGlobal('STAMHOOFD', { ...STAMHOOFD, userMode: 'organization' });
});
afterEach(() => {
    vi.unstubAllGlobals();
});

function renderBox(administrationFee = AdministrationFeeSettings.create({}), { type = 'webshop' as 'webshop' | 'registration', isSeller = false } = {}) {
    const organization = Organization.create({ privateMeta: OrganizationPrivateMetaData.create({}) });
    return render(EditPaymentMethodsBox, {
        props: {
            type,
            privateConfig: PrivatePaymentConfiguration.create({}),
            config: PaymentConfiguration.create({
                paymentMethods: [PaymentMethod.PointOfSale],
                administrationFee,
            }),
        },
        global: {
            provide: {
                $context: {
                    platform: Platform.create({ membershipOrganizationId: isSeller ? organization.id : null }),
                    organization,
                    authenticatedServer: { request: async () => ({ data: [] }) },
                    auth: { hasFullAccess: () => true },
                },
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    $isStamhoofd: true,
                    formatPrice: Formatter.price.bind(Formatter),
                } as any,
            },
        },
    });
}

test('shows the administration fee example for amounts of € 5 and € 10', async () => {
    // € 0,50 fixed + 2%
    renderBox(AdministrationFeeSettings.create({ fixed: 5000, percentage: 200, zeroIfZero: false }));

    await expect.element(page.getByText(/Voorbeeld:/)).toHaveTextContent(
        'Voorbeeld: de aangerekende administratiekost bedraagt € 0,60 op een bedrag van € 5, en € 0,70 op een bedrag van € 10.',
    );
});

test('shows an amount of € 0 as second example when no fee is charged for € 0', async () => {
    renderBox(AdministrationFeeSettings.create({ fixed: 5000, percentage: 200, zeroIfZero: true }));

    await expect.element(page.getByText(/Voorbeeld:/)).toHaveTextContent(
        'Voorbeeld: de aangerekende administratiekost bedraagt € 0,60 op een bedrag van € 5, en € 0 op een bedrag van € 0.',
    );
});

test('only Stamhoofd itself can accept credits and purchase orders', async () => {
    const { emitted, container } = renderBox(undefined, { type: 'registration', isSeller: true });

    await expect.element(page.getByTestId('enable-credits')).toBeVisible();
    container.querySelector<HTMLElement>('[data-testid="enable-credits"] label.text')!.click();
    const patches = emitted('patch:config') as [AutoEncoderPatchType<PaymentConfiguration>][];
    expect(patches.at(-1)![0].enableCredits).toBe(true);
});

test.each([
    ['another organization', { type: 'registration' as const }],
    ['a webshop of Stamhoofd', { isSeller: true }],
])('does not show the setting for credits for %s', async (_, options) => {
    renderBox(undefined, options);

    await expect.element(page.getByText('Ter plaatse').first()).toBeVisible();
    expect(page.getByTestId('enable-credits').query()).toBeNull();
});
