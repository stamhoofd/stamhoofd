import { CartItem, CartItemOption, Checkout, Option, OptionMenu, Product, ProductDateRange, ProductPrice, ProductType, TranslatedString, UitpasEventResponse, UitpasNumberAndPrice, Webshop, WebshopMetaData, WebshopOrderMode } from '@stamhoofd/structures';
import { SimpleError } from '@stamhoofd/common-errors';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import CartItemView from './CartItemView.vue';

function renderCartItemView(props: InstanceType<typeof CartItemView>['$props'], request?: (request: any) => Promise<{ data: { prices: number[] } }>) {
    return render(CartItemView, {
        props,
        global: {
            provide: {
                $context: { optionalAuthenticatedServer: { request } },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_show: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                    $isMobile: false,
                    $isIOS: false,
                    $isAndroid: false,
                    $context: null,
                    formatPrice: Formatter.price.bind(Formatter),
                    formatDate: Formatter.date.bind(Formatter),
                } as any,
            },
            directives: {
                tooltip: {},
                copyable: {},
            },
        },
    });
}

test('live editing stops saving when the item no longer changes, although saving recalculates its prices', async () => {
    const product = Product.create({
        name: TranslatedString.create('Ticket'),
        prices: [ProductPrice.create({ name: TranslatedString.create('Volwassen'), price: 1000 }), ProductPrice.create({ name: TranslatedString.create('Kind'), price: 500 })],
        // Like the existing webshops that order one at a time: the amount can still be chosen
        allowMultiple: true,
    });
    const webshop = Webshop.create({ products: [product], meta: WebshopMetaData.create({ orderMode: WebshopOrderMode.Single }) });

    // Like the webshop: a reactive checkout whose cart holds the item that is edited in place
    const checkout = reactive(Checkout.create({})) as Checkout;
    checkout.cart.addItem(CartItem.createDefault(product, checkout.cart, webshop, { admin: false }), false);
    const cartItem = checkout.cart.items[0];

    // Storing the cart recalculates the prices of its items, which mutates the edited item
    const liveSaveHandler = vi.fn(() => checkout.update(webshop));
    const warn = vi.spyOn(console, 'warn');

    renderCartItemView({ cartItem, oldItem: cartItem, checkout, webshop, saveHandler: vi.fn(), liveSaveHandler, embedded: true });
    // Mounting fills in defaults on the item, which is saved once as well
    await new Promise(resolve => setTimeout(resolve, 100));
    liveSaveHandler.mockClear();

    cartItem.amount = 3;
    await vi.waitFor(() => expect(liveSaveHandler).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 100));

    expect(liveSaveHandler).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.some(args => String(args[0]).includes('Maximum recursive updates'))).toBe(false);
});

test('live editing only stores UiTPAS numbers on the item while a UiTPAS price is selected', async () => {
    const basePrice = ProductPrice.create({ name: TranslatedString.create('Volwassen'), price: 1000 });
    const uitpasPrice = ProductPrice.create({ name: TranslatedString.create('UiTPAS'), price: 250, uitpasBaseProductPriceId: basePrice.id });
    // Like the existing webshops that order one at a time: the amount can still be chosen
    const product = Product.create({ name: TranslatedString.create('Ticket'), prices: [basePrice, uitpasPrice], allowMultiple: true });
    const webshop = Webshop.create({ products: [product], meta: WebshopMetaData.create({ orderMode: WebshopOrderMode.Single }) });

    const checkout = reactive(Checkout.create({})) as Checkout;
    checkout.cart.addItem(CartItem.createDefault(product, checkout.cart, webshop, { admin: false }), false);
    const cartItem = checkout.cart.items[0];
    cartItem.amount = 2;

    renderCartItemView({ cartItem, oldItem: cartItem, checkout, webshop, saveHandler: vi.fn(), liveSaveHandler: vi.fn(), embedded: true });
    await new Promise(resolve => setTimeout(resolve, 100));

    // The cart is stored with this item and validated later on (e.g. when opening the checkout)
    expect(cartItem.uitpasNumbers).toHaveLength(0);
    expect(() => checkout.cart.validate(webshop)).not.toThrow();

    cartItem.productPrice = uitpasPrice.clone();
    await vi.waitFor(() => expect(cartItem.uitpasNumbers).toHaveLength(2));

    cartItem.productPrice = basePrice.clone();
    await vi.waitFor(() => expect(cartItem.uitpasNumbers).toHaveLength(0));
});

test('a ticket without a location still shows its date', async () => {
    const dateRange = ProductDateRange.create({ startDate: new Date(2026, 10, 14, 20), endDate: new Date(2026, 10, 14, 23) });
    const product = Product.create({ name: TranslatedString.create('Ticket'), type: ProductType.Ticket, dateRange, location: null, prices: [ProductPrice.create({ price: 1000 })] });
    const webshop = Webshop.create({ products: [product], meta: WebshopMetaData.create({ orderMode: WebshopOrderMode.Bulk }) });
    const checkout = Checkout.create({});
    const cartItem = CartItem.createDefault(product, checkout.cart, webshop, { admin: false });

    const screen = renderCartItemView({ cartItem, checkout, webshop, saveHandler: vi.fn(), embedded: true });

    await expect.element(screen.getByText(Formatter.capitalizeFirstLetter(dateRange.toString()))).toBeVisible();
});

/**
 * A ticket of € 20 without a seating plan, with a social tariff of € 4, and a chosen option of € 3
 */
function renderUitpasTicket({ reduces, tariffShare, linked = true, admin = false }: { reduces: boolean; tariffShare: number; linked?: boolean; admin?: boolean }) {
    const basePrice = ProductPrice.create({ name: TranslatedString.create('Basistarief'), price: 20_00_00 });
    const uitpasPrice = ProductPrice.create({ name: TranslatedString.create('Kansentarief'), price: 4_00_00, uitpasBaseProductPriceId: basePrice.id, uitpasReducesExtraCosts: reduces });
    const optionMenu = OptionMenu.create({ name: TranslatedString.create('Drankje'), options: [Option.create({ name: TranslatedString.create('Cocktail'), price: 3_00_00 }), Option.create({ name: TranslatedString.create('Water') })] });
    const product = Product.create({
        name: TranslatedString.create('Voorstelling'),
        prices: [basePrice, uitpasPrice],
        optionMenus: [optionMenu],
        uitpasEvent: linked ? UitpasEventResponse.create({ url: 'https://example.com/event', name: 'Voorstelling' }) : null,
    });
    const webshop = Webshop.create({ products: [product], meta: WebshopMetaData.create({ orderMode: WebshopOrderMode.Cart }) });
    const cartItem = reactive(CartItem.create({
        product,
        productPrice: uitpasPrice,
        options: [CartItemOption.create({ optionMenu, option: optionMenu.options[0] })],
        uitpasNumbers: [UitpasNumberAndPrice.create({ uitpasNumber: '0900011354819', price: uitpasPrice.price })],
    })) as CartItem;

    const request = vi.fn(async ({ body }: { body: { basePrices: number[] } }) => {
        await new Promise(resolve => setTimeout(resolve, 50));
        return { data: { prices: body.basePrices.map(price => price * tariffShare) } };
    });
    const saveHandler = vi.fn();
    const { container } = renderCartItemView({ cartItem, oldItem: admin ? cartItem.clone() : null, admin, checkout: Checkout.create({}), webshop, saveHandler }, request);
    const button = () => container.querySelector<HTMLButtonElement>('[data-testid="save-button"]')!;
    return {
        cartItem,
        optionMenu,
        request,
        saveHandler,
        save: () => button().click(),
        price: () => button().querySelector('.button-total')?.textContent?.replace(/\s+/g, ' ').trim(),
        message: () => container.querySelector('[data-testid="input-error"]')?.textContent ?? null,
        hasTariffDifference: () => container.querySelector('[data-testid="uitpas-tariff-difference"]') !== null,
        typeNumber: (value: string) => {
            const input = container.querySelector<HTMLInputElement>('[data-testid="uitpas-input"]')!;
            input.value = value;
            input.dispatchEvent(new Event('input'));
        },
    };
}

test.each([
    { reduces: true, estimate: '€ 4,60', price: '€ 5,75' },
    { reduces: false, estimate: '€ 7', price: '€ 8' },
])('without seats, another UiTPAS tariff is shown before the ticket is added (reduced extra costs: $reduces)', async ({ reduces, estimate, price }) => {
    const view = renderUitpasTicket({ reduces, tariffShare: 0.25 });
    await vi.waitFor(() => expect(view.price()).toBe(estimate));
    expect(view.hasTariffDifference()).toBe(false);

    view.save();
    await vi.waitFor(() => expect(view.message()).not.toBeNull());
    expect(view.price()).toBe(price);
    expect(view.hasTariffDifference()).toBe(true);
    expect(view.saveHandler).not.toHaveBeenCalled();

    view.save();
    await vi.waitFor(() => expect(view.saveHandler).toHaveBeenCalledTimes(1));
});

test('without seats, a ticket with the expected UiTPAS tariff is added at once', async () => {
    const view = renderUitpasTicket({ reduces: true, tariffShare: 0.2 });

    view.save();
    await vi.waitFor(() => expect(view.saveHandler).toHaveBeenCalledTimes(1));
    expect(view.message()).toBeNull();
    expect(view.request).toHaveBeenCalledTimes(1);
});

test('the UiTPAS tariff is calculated again when an option changes in the meantime', async () => {
    const view = renderUitpasTicket({ reduces: true, tariffShare: 0.2 });

    view.save();
    await vi.waitFor(() => expect(view.request).toHaveBeenCalledTimes(1));
    view.cartItem.options = [CartItemOption.create({ optionMenu: view.optionMenu, option: view.optionMenu.options[1] })];

    await vi.waitFor(() => expect(view.saveHandler).toHaveBeenCalledTimes(1));
    expect(view.request).toHaveBeenCalledTimes(2);
    expect(view.cartItem.uitpasNumbers.map(n => [n.price, n.regularPrice])).toEqual([[4_00_00, 20_00_00]]);
});

test('the error of a UiTPAS number disappears when the number is corrected', async () => {
    const view = renderUitpasTicket({ reduces: true, tariffShare: 0.2 });
    view.request.mockRejectedValueOnce(new SimpleError({ code: 'non_active_social_tariff', message: 'Not active', field: 'uitpasNumbers.0' }));

    view.save();
    await vi.waitFor(() => expect(view.message()).toContain('Not active'));

    view.typeNumber('0900011354829');
    await vi.waitFor(() => expect(view.message()).toBeNull());
});

test('a quantity discount is not promised for a UiTPAS tariff', async () => {
    const view = renderUitpasTicket({ reduces: true, tariffShare: 0.2 });
    await vi.waitFor(() => expect(view.price()).toBeDefined());
    const price = view.price();
    view.cartItem.productPrice.discountPrice = 1_00_00;
    view.cartItem.productPrice.discountAmount = 1;

    await new Promise(resolve => setTimeout(resolve, 50));
    expect(view.price()).toBe(price);
});

test('an administrator can edit an order without checking its UiTPAS numbers again, until one changes', async () => {
    const view = renderUitpasTicket({ reduces: true, tariffShare: 0.2, linked: false, admin: true });

    view.save();
    await vi.waitFor(() => expect(view.saveHandler).toHaveBeenCalledTimes(1));
    expect(view.request).not.toHaveBeenCalled();

    view.typeNumber('0900011354829');
    view.save();
    await vi.waitFor(() => expect(view.saveHandler).toHaveBeenCalledTimes(2));
    expect(view.request).toHaveBeenCalledTimes(1);
});
