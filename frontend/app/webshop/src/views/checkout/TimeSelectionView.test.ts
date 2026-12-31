import { Address, CartItem, Checkout, Product, ProductPrice, ProductType, TranslatedString, Webshop, WebshopTakeoutMethod, WebshopTimeSlot, WebshopTimeSlots } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import TimeSelectionView from './TimeSelectionView.vue';

function renderTimeSelectionView(timeSlots: WebshopTimeSlot[], options: { chosen?: WebshopTimeSlot; persons?: boolean } = {}) {
    const checkout = reactive(Checkout.create({
        checkoutMethod: WebshopTakeoutMethod.create({ name: TranslatedString.create('Lokaal'), address: Address.create({ street: 'Dorpsstraat', number: '1', postalCode: '9000', city: 'Gent', country: Country.Belgium }), timeSlots: WebshopTimeSlots.create({ timeSlots }) }),
        timeSlot: options.chosen ?? null,
    })) as Checkout;
    if (options.persons) {
        const product = Product.create({ name: TranslatedString.create('Volwassene'), type: ProductType.Person, prices: [ProductPrice.create({ price: 1000 })] });
        const webshop = Webshop.create({ products: [product] });
        checkout.cart.addItem(CartItem.createDefault(product, checkout.cart, webshop, { admin: false }), false);
    }
    const continueCheckout = vi.fn().mockResolvedValue(undefined);
    const saveCheckout = vi.fn();

    render(TimeSelectionView, {
        props: { continueCheckout },
        global: {
            provide: {
                $checkoutManager: { checkout, saveCheckout },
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
                    formatDateWithDay: Formatter.dateWithDay.bind(Formatter),
                    formatMinutes: Formatter.minutes.bind(Formatter),
                } as any,
            },
            directives: {
                tooltip: {},
            },
        },
    });
    return { checkout, continueCheckout, saveCheckout };
}

const full = () => WebshopTimeSlot.create({ date: new Date(Date.UTC(2030, 4, 4, 12)), maxOrders: 5, usedOrders: 5 });
const available = () => WebshopTimeSlot.create({ date: new Date(Date.UTC(2030, 4, 5, 12)), maxOrders: 5, usedOrders: 2 });
const personsFull = () => WebshopTimeSlot.create({ date: new Date(Date.UTC(2030, 4, 3, 12)), maxPersons: 10, usedPersons: 10 });
const unlimited = () => WebshopTimeSlot.create({ date: new Date(Date.UTC(2030, 4, 6, 12)) });

test('a full time slot cannot be chosen and the first available one is the default', async () => {
    const slots = [full(), available(), unlimited()];
    const { checkout, continueCheckout } = renderTimeSelectionView(slots);

    const radios = page.getByRole('radio');
    await expect.element(radios.nth(0)).toBeDisabled();
    await expect.element(radios.nth(1)).toBeChecked();
    expect(checkout.timeSlot?.id).toBe(slots[1].id);

    await page.getByRole('button', { name: /Doorgaan/ }).click();
    await vi.waitFor(() => expect(continueCheckout).toHaveBeenCalled());
    expect(checkout.timeSlot?.id).toBe(slots[1].id);
});

test('keeps an earlier chosen time slot that is still available', async () => {
    const slots = [full(), available(), unlimited()];
    const { checkout } = renderTimeSelectionView(slots, { chosen: slots[2] });

    await expect.element(page.getByRole('radio').nth(2)).toBeChecked();
    expect(checkout.timeSlot?.id).toBe(slots[2].id);
    await expect.element(page.getByText('Het gekozen tijdstip is helaas volzet. Kies een ander tijdstip indien mogelijk.')).not.toBeInTheDocument();
});

test('explains that every time slot is full instead of continuing', async () => {
    const { checkout, continueCheckout } = renderTimeSelectionView([full(), full()]);

    await page.getByRole('button', { name: /Doorgaan/ }).click();

    await expect.element(page.getByText('Alle tijdstippen zijn helaas volzet.')).toBeVisible();
    expect(continueCheckout).not.toHaveBeenCalled();
    expect(checkout.timeSlot).toBeNull();
});

test('[Regression] tells that an earlier chosen time slot became full and moves to the first available one', async () => {
    const slots = [full(), available(), unlimited()];
    const { checkout, saveCheckout } = renderTimeSelectionView(slots, { chosen: slots[0] });

    await expect.element(page.getByRole('radio').nth(1)).toBeChecked();
    expect(checkout.timeSlot?.id).toBe(slots[1].id);
    expect(saveCheckout).toHaveBeenCalled();
    await expect.element(page.getByText('Het gekozen tijdstip is helaas volzet. Kies een ander tijdstip indien mogelijk.')).toBeVisible();
});

test('does not suggest another time slot when all of them became full', async () => {
    const slots = [full(), full()];
    renderTimeSelectionView(slots, { chosen: slots[0] });

    await expect.element(page.getByText('Alle tijdstippen zijn helaas volzet.')).toBeVisible();
});

test('a time slot without remaining persons stays available for a cart without persons', async () => {
    const slots = [personsFull(), available()];
    const { checkout } = renderTimeSelectionView(slots);

    const radios = page.getByRole('radio');
    await expect.element(radios.nth(0)).toBeEnabled();
    await expect.element(radios.nth(0)).toBeChecked();
    await expect.element(page.getByText('Volzet')).not.toBeInTheDocument();
    expect(checkout.timeSlot?.id).toBe(slots[0].id);
});

test('a time slot without remaining persons cannot be chosen for a cart with persons', async () => {
    const slots = [personsFull(), available()];
    const { checkout } = renderTimeSelectionView(slots, { persons: true });

    const radios = page.getByRole('radio');
    await expect.element(radios.nth(0)).toBeDisabled();
    await expect.element(radios.nth(1)).toBeChecked();
    await expect.element(page.getByText('Volzet')).toBeVisible();
    expect(checkout.timeSlot?.id).toBe(slots[1].id);
});
