import { SimpleError } from '@stamhoofd/common-errors';
import { AdministrationFeeSettings, CartItem, CartReservedSeat, Checkout, Discount, PaymentConfiguration, Product, ProductDiscount, ProductDiscountSettings, ProductPrice, ProductSelector, ProductsSelector, ProductType, UitpasEventResponse, UitpasNumberAndPrice, SeatingPlan, SeatingPlanCategory, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, Webshop, WebshopMetaData, WebshopOrderMode } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import ChooseSeatsView from './ChooseSeatsView.vue';

const section = SeatingPlanSection.create({
    rows: [SeatingPlanRow.create({
        label: 'A',
        seats: [
            SeatingPlanSeat.create({ label: '1', category: 'standard' }),
            SeatingPlanSeat.create({ label: '2', category: 'comfort' }),
            SeatingPlanSeat.create({ label: '3', category: 'crew' }),
        ],
    })],
});
const standard = SeatingPlanCategory.create({ id: 'standard', name: 'Standaard' });
const comfort = SeatingPlanCategory.create({ id: 'comfort', name: 'Comfort', price: 8_00_00 });
const crew = SeatingPlanCategory.create({ id: 'crew', name: 'Medewerkers', price: 1_00_00, adminOnly: true });
const uitpasBasePrice = ProductPrice.create({ name: 'Basistarief', price: 20_00_00 });
const uitpasPrice = ProductPrice.create({ name: 'Kansentarief', price: 4_00_00, uitpasBaseProductPriceId: uitpasBasePrice.id, uitpasReducesExtraCosts: true });
const unused = SeatingPlanCategory.create({ id: 'unused', name: 'Balkon', price: 3_00_00 });

function seat(label: string) {
    return CartReservedSeat.create({ section: section.id, row: 'A', seat: label });
}

function renderView({ seats = [], admin = false, price = ProductPrice.create({ price: 14_00_00 }), categories = [standard, comfort, crew, unused], meta = {}, discount = 0, uitpasRequest }: {
    seats?: CartReservedSeat[];
    admin?: boolean;
    price?: ProductPrice;
    categories?: SeatingPlanCategory[];
    meta?: { orderMode?: WebshopOrderMode; paymentConfiguration?: PaymentConfiguration };
    discount?: number;
    /** Links a UiTPAS event, and answers the request for its social tariff */
    uitpasRequest?: () => Promise<{ data: { prices: number[] } }>;
} = {}) {
    const seatingPlan = SeatingPlan.create({ sections: [section], categories });
    const product = Product.create({ name: 'Zaterdag', type: ProductType.Ticket, prices: uitpasRequest ? [uitpasBasePrice, price] : [price], seatingPlanId: seatingPlan.id, uitpasEvent: uitpasRequest ? UitpasEventResponse.create({ url: 'https://example.com/event', name: 'Zaterdag' }) : null });
    const defaultDiscounts = discount
        ? [Discount.create({
                productDiscounts: [ProductDiscountSettings.create({
                    product: ProductsSelector.create({ products: [ProductSelector.create({ productId: product.id })] }),
                    discounts: [ProductDiscount.create({ discountPerPiece: discount })],
                })],
            })]
        : [];
    const webshop = Webshop.create({
        products: [product],
        meta: WebshopMetaData.create({ orderMode: WebshopOrderMode.Cart, ...meta, seatingPlans: [seatingPlan], defaultDiscounts }),
    });
    const cartItem = reactive(CartItem.create({ product, productPrice: price, amount: 2, seats })) as CartItem;
    if (uitpasRequest) {
        cartItem.uitpasNumbers = ['0900011354819', '0900011354829'].map(uitpasNumber => UitpasNumberAndPrice.create({ uitpasNumber, price: price.price }));
    }
    const saveHandler = vi.fn();

    const screen = render(ChooseSeatsView, {
        props: { cartItem, webshop, admin, checkout: Checkout.create({}), saveHandler },
        global: {
            provide: {
                $context: { optionalAuthenticatedServer: { request: uitpasRequest } },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                    $isMobile: false,
                    $context: null,
                    formatPrice: Formatter.price.bind(Formatter),
                    formatPriceChange: Formatter.priceChange.bind(Formatter),
                } as any,
            },
            directives: {
                tooltip: {},
                copyable: {},
            },
        },
    });

    return {
        cartItem,
        saveHandler,
        container: screen.container,
        legend: () => [...screen.container.querySelectorAll('[data-testid="seat-category-legend"] li')].map(e => normalize(e.textContent)),
        price: () => normalize(screen.container.querySelector('[data-testid="confirm-seats-button"] .button-total')?.textContent),
    };
}

function normalize(text: string | null | undefined) {
    return text?.replace(/\s+/g, ' ').trim() ?? null;
}

test('the legend lists the categories a visitor can choose with their extra price', () => {
    expect(renderView().legend()).toEqual(['Standaard', 'Comfort+ € 8']);
});

test('the legend also lists the categories for admins to an admin', () => {
    expect(renderView({ admin: true }).legend()).toEqual(['Standaard', 'Comfort+ € 8', 'Medewerkers+ € 1']);
});

test('the legend does not mention extra prices that are not charged', () => {
    const price = ProductPrice.create({ price: 14_00_00, allowCustomPrice: true, customPriceIncludesExtraCosts: true });
    expect(renderView({ price }).legend()).toEqual(['Standaard', 'Comfort']);
});

test('the legend mentions seats of which the category was deleted, because they have no extra price', () => {
    expect(renderView({ categories: [comfort] }).legend()).toEqual(['Andere plaatsen', 'Comfort+ € 8']);
});

test('a category without a name still gets a label', () => {
    const unnamed = SeatingPlanCategory.create({ id: 'comfort', price: 8_00_00 });
    expect(renderView({ categories: [standard, unnamed] }).legend()).toEqual(['Standaard', 'Naamloos+ € 8']);
});

test('there is no legend when there is only one category without an extra price', () => {
    expect(renderView({ categories: [standard] }).legend()).toEqual([]);
});

test('the button shows the price with the extra prices once all seats are chosen', async () => {
    const view = renderView({ seats: [seat('1')] });
    expect(view.price()).toBeNull();

    view.cartItem.seats = [seat('1'), seat('2')];
    await vi.waitFor(() => expect(view.price()).toBe('€ 36'));
});

test('the price in the button includes the discounts of the webshop', () => {
    expect(renderView({ seats: [seat('1'), seat('2')], discount: 2_00_00 }).price()).toBe('€ 34');
});

test('without a cart, the button only shows the price when there are no other costs', () => {
    const seats = [seat('1'), seat('2')];
    expect(renderView({ seats, meta: { orderMode: WebshopOrderMode.Single } }).price()).toBe('€ 36');

    const paymentConfiguration = PaymentConfiguration.create({ administrationFee: AdministrationFeeSettings.create({ fixed: 1_00_00 }) });
    expect(renderView({ seats, meta: { orderMode: WebshopOrderMode.Single, paymentConfiguration } }).price()).toBeNull();
});

test('the social tariff is calculated for the chosen seats, which can not change in the meantime', async () => {
    let answer: (response: { data: { prices: number[] } }) => void;
    const uitpasRequest = vi.fn(() => new Promise<{ data: { prices: number[] } }>(resolve => answer = resolve));
    const { container, cartItem, saveHandler, price } = renderView({ seats: [seat('1'), seat('2')], price: uitpasPrice, uitpasRequest });
    expect(price()).toBe('€ 9,60');

    container.querySelector<HTMLButtonElement>('[data-testid="confirm-seats-button"]')!.click();
    await vi.waitFor(() => expect(uitpasRequest).toHaveBeenCalledWith(expect.objectContaining({ body: expect.objectContaining({ basePrices: [20_00_00, 28_00_00] }) })));
    container.querySelector<HTMLButtonElement>('[data-testid="seat-button"]')!.click();
    expect(cartItem.seats.map(s => s.seat)).toEqual(['1', '2']);
    expect(saveHandler).not.toHaveBeenCalled();

    // Another tariff than the price in the button: the visitor first sees the new price
    answer!({ data: { prices: [5_00_00, 7_00_00] } });
    await vi.waitFor(() => expect(container.querySelector('[data-testid="input-error"]')).not.toBeNull());
    expect(price()).toBe('€ 12');
    expect(saveHandler).not.toHaveBeenCalled();

    container.querySelector<HTMLButtonElement>('[data-testid="confirm-seats-button"]')!.click();
    await vi.waitFor(() => expect(uitpasRequest).toHaveBeenCalledTimes(2));
    answer!({ data: { prices: [5_00_00, 7_00_00] } });
    await vi.waitFor(() => expect(saveHandler).toHaveBeenCalledTimes(1));
    expect(cartItem.uitpasNumbers.map(n => [n.price, n.regularPrice])).toEqual([[5_00_00, 20_00_00], [7_00_00, 28_00_00]]);
});

test('nothing is saved when the request for the social tariff is aborted', async () => {
    const uitpasRequest = vi.fn().mockRejectedValue(new SimpleError({ code: 'network_abort', message: 'Aborted' }));
    const { container, saveHandler } = renderView({ seats: [seat('1'), seat('2')], price: uitpasPrice, uitpasRequest });

    container.querySelector<HTMLButtonElement>('[data-testid="confirm-seats-button"]')!.click();
    await vi.waitFor(() => expect(uitpasRequest).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(saveHandler).not.toHaveBeenCalled();
});

test('the plan and the legend use the chosen color, with a readable number on a selected seat', () => {
    const chosen = SeatingPlanCategory.create({ id: 'comfort', name: 'Comfort', price: 8_00_00, color: '#FFE600' });
    const { container } = renderView({ seats: [seat('1'), seat('2')], categories: [standard, chosen] });

    const dots = container.querySelectorAll<HTMLElement>('[data-testid="seat-category-legend"] .color');
    expect(dots[1].style.getPropertyValue('--color')).toBe('#FFE600');

    const selected = container.querySelectorAll('[data-testid="seat-button"]')[1];
    expect(getComputedStyle(selected, '::after').backgroundColor).toBe('rgb(255, 230, 0)');
    expect(getComputedStyle(selected).color).toBe('rgb(0, 0, 0)');
});
