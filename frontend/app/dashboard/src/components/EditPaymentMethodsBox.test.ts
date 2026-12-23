import { AdministrationFeeSettings, Organization, OrganizationPrivateMetaData, PaymentConfiguration, PaymentMethod, Platform, PrivatePaymentConfiguration } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import EditPaymentMethodsBox from './EditPaymentMethodsBox.vue';

function renderBox(administrationFee: AdministrationFeeSettings) {
    render(EditPaymentMethodsBox, {
        props: {
            type: 'webshop',
            privateConfig: PrivatePaymentConfiguration.create({}),
            config: PaymentConfiguration.create({
                paymentMethods: [PaymentMethod.PointOfSale],
                administrationFee,
            }),
        },
        global: {
            provide: {
                $context: {
                    platform: Platform.create({}),
                    organization: Organization.create({ privateMeta: OrganizationPrivateMetaData.create({}) }),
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
