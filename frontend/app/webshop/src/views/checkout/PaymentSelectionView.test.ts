import { SimpleError } from '@stamhoofd/common-errors';
import { Checkout, Organization, PaymentMethod, Webshop } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import PaymentSelectionView from './PaymentSelectionView.vue';

function renderPaymentSelectionView(options: { request: () => Promise<unknown>; handleCheckoutError: () => Promise<void> }) {
    const webshop = Webshop.create({});
    webshop.meta.paymentConfiguration.paymentMethods = [PaymentMethod.PointOfSale];
    const checkout = reactive(Checkout.create({})) as Checkout;

    render(PaymentSelectionView, {
        props: { handleCheckoutError: options.handleCheckoutError },
        global: {
            provide: {
                $checkoutManager: { checkout, saveCheckout: vi.fn() },
                $webshopManager: {
                    webshop,
                    organization: Organization.create({}),
                    preview: false,
                    optionalAuthenticatedServer: { request: options.request },
                },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_show: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
            },
            stubs: {
                CartPreview: true,
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                    $isMobile: false,
                    $isPhone: false,
                    $isIOS: false,
                    $isAndroid: false,
                    formatPrice: Formatter.price.bind(Formatter),
                } as any,
            },
            directives: {
                tooltip: {},
            },
        },
    });
}

test('shows the order error and stops loading when handling the error fails too', async () => {
    const request = vi.fn().mockRejectedValue(new SimpleError({ code: 'stock', message: 'Dit artikel is uitverkocht', field: 'cart' }));
    const handleCheckoutError = vi.fn().mockRejectedValue(new Error('Reload failed'));
    renderPaymentSelectionView({ request, handleCheckoutError });

    await page.getByTestId('save-button').click();

    await expect.element(page.getByText('Dit artikel is uitverkocht')).toBeVisible();
    expect(handleCheckoutError).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(document.querySelector('button[type=submit][aria-busy=true]')).toBeNull());

    await page.getByTestId('save-button').click();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
});
