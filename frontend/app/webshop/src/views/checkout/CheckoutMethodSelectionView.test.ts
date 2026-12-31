import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import Radio from '@stamhoofd/components/inputs/Radio.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { CheckoutMethod } from '@stamhoofd/structures';
import { Address, Checkout, TranslatedString, Webshop, WebshopDeliveryMethod, WebshopMetaData, WebshopOnSiteMethod, WebshopTakeoutMethod, WebshopTimeSlot, WebshopTimeSlots } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import CheckoutMethodSelectionView from './CheckoutMethodSelectionView.vue';

const address = () => Address.create({ street: 'Dorpsstraat', number: '1', postalCode: '9000', city: 'Gent', country: Country.Belgium });

function createMethod(name: string, timeSlots: WebshopTimeSlot[]) {
    return WebshopTakeoutMethod.create({
        name: TranslatedString.create(name),
        address: address(),
        timeSlots: WebshopTimeSlots.create({ timeSlots }),
    });
}

const full = () => WebshopTimeSlot.create({ date: new Date(Date.UTC(2030, 4, 4, 12)), maxOrders: 5, usedOrders: 5 });
const available = () => WebshopTimeSlot.create({ date: new Date(Date.UTC(2030, 4, 5, 12)), maxOrders: 5, usedOrders: 2 });

function renderCheckoutMethodSelectionView(methods: CheckoutMethod[], chosen: CheckoutMethod | null = null) {
    const webshop = Webshop.create({ meta: WebshopMetaData.create({ checkoutMethods: methods }) });
    const checkout = reactive(Checkout.create({ checkoutMethod: chosen })) as Checkout;
    const continueCheckout = vi.fn().mockResolvedValue(undefined);
    const saveCheckout = vi.fn();

    render(CheckoutMethodSelectionView, {
        props: { continueCheckout },
        global: {
            provide: {
                $checkoutManager: { checkout, saveCheckout },
                $webshopManager: { webshop },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_show: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                    $isMobile: false,
                    $isPhone: false,
                    $isIOS: false,
                    $isAndroid: false,
                    capitalizeFirstLetter: Formatter.capitalizeFirstLetter.bind(Formatter),
                    formatDate: Formatter.date.bind(Formatter),
                    formatMinutes: Formatter.minutes.bind(Formatter),
                } as any,
            },
            // The view uses the globally registered components of the app
            components: { SaveView, STErrorsDefault, STList, STListItem, Radio },
            directives: {
                tooltip: {},
            },
        },
    });
    return { checkout, continueCheckout, saveCheckout };
}

test('a checkout method whose only time slot is full cannot be chosen', async () => {
    const methods = [createMethod('Lokaal', [full()]), createMethod('Sporthal', [available()])];
    const { checkout, continueCheckout } = renderCheckoutMethodSelectionView(methods);

    const radios = page.getByRole('radio');
    await expect.element(radios.nth(0)).toBeDisabled();
    await expect.element(radios.nth(1)).toBeChecked();

    await page.getByRole('button', { name: /Doorgaan/ }).click();
    await vi.waitFor(() => expect(continueCheckout).toHaveBeenCalled());
    expect(checkout.checkoutMethod?.id).toBe(methods[1].id);
});

test('[Regression] tells that an earlier chosen checkout method became full and moves to the first available one', async () => {
    const methods = [createMethod('Lokaal', [full()]), createMethod('Sporthal', [available()])];
    const { checkout, saveCheckout } = renderCheckoutMethodSelectionView(methods, methods[0]);

    await expect.element(page.getByRole('radio').nth(1)).toBeChecked();
    expect(checkout.checkoutMethod?.id).toBe(methods[1].id);
    expect(saveCheckout).toHaveBeenCalled();
    await expect.element(page.getByText('Het gekozen tijdstip is helaas volzet. Kies een ander tijdstip indien mogelijk.')).toBeVisible();
});

test('explains that every checkout method is full instead of continuing', async () => {
    const methods = [createMethod('Lokaal', [full()]), createMethod('Sporthal', [full()])];
    const { checkout, continueCheckout } = renderCheckoutMethodSelectionView(methods);

    await page.getByRole('button', { name: /Doorgaan/ }).click();

    await expect.element(page.getByText('Het evenement is helaas volzet. We aanvaarden geen verdere bestellingen.')).toBeVisible();
    expect(continueCheckout).not.toHaveBeenCalled();
    expect(checkout.checkoutMethod).toBeNull();
});

const takeout = () => createMethod('Lokaal', [available()]);
const delivery = () => WebshopDeliveryMethod.create({ name: TranslatedString.create('Aan huis'), timeSlots: WebshopTimeSlots.create({ timeSlots: [available()] }) });
const onSite = () => WebshopOnSiteMethod.create({ name: TranslatedString.create('Feestzaal'), address: address(), timeSlots: WebshopTimeSlots.create({ timeSlots: [available()] }) });

test.each([
    { name: 'only takeout', methods: () => [takeout(), takeout()], title: 'Kies je afhaalmethode' },
    { name: 'only delivery', methods: () => [delivery(), delivery()], title: 'Kies je leveringsmethode' },
    { name: 'only on-site', methods: () => [onSite(), onSite()], title: 'Kies je locatie' },
    { name: 'takeout and delivery', methods: () => [takeout(), delivery()], title: 'Kies een afhaal- of leveringsmethode' },
    { name: 'takeout, delivery and on-site', methods: () => [takeout(), delivery(), onSite()], title: 'Kies hoe je je bestelling wil ontvangen' },
])('the title follows the offered checkout methods: $name', async ({ methods, title }) => {
    renderCheckoutMethodSelectionView(methods());

    await expect.element(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveTextContent(title);
});
