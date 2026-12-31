import { SimpleError } from '@stamhoofd/common-errors';
import { AdministrationFeeSettings, CartItem, CartReservedSeat, Checkout, Discount, PaymentConfiguration, Product, ProductDiscount, ProductDiscountSettings, ProductPrice, ProductSelector, ProductType, ProductsSelector, SeatMarkings, SeatingMasterplan, SeatingMasterplanElement, SeatingMasterplanElementType, SeatingMasterplanLabelVisibility, SeatingMasterplanZone, SeatingPlan, SeatingPlanCategory, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, TranslatedString, UitpasEventResponse, UitpasNumberAndPrice, Webshop, WebshopMetaData, WebshopOrderMode } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';

import { CenteredMessage } from '../overlays/CenteredMessage.ts';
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
const standard = SeatingPlanCategory.create({ id: 'standard', name: TranslatedString.create('Standaard') });
const comfort = SeatingPlanCategory.create({ id: 'comfort', name: TranslatedString.create('Comfort'), price: 8_00_00 });
const crew = SeatingPlanCategory.create({ id: 'crew', name: TranslatedString.create('Medewerkers'), price: 1_00_00, adminOnly: true });
const uitpasBasePrice = ProductPrice.create({ name: TranslatedString.create('Basistarief'), price: 20_00_00 });
const uitpasPrice = ProductPrice.create({ name: TranslatedString.create('Kansentarief'), price: 4_00_00, uitpasBaseProductPriceId: uitpasBasePrice.id, uitpasReducesExtraCosts: true });
const unused = SeatingPlanCategory.create({ id: 'unused', name: TranslatedString.create('Balkon'), price: 3_00_00 });

function seat(label: string) {
    return CartReservedSeat.create({ section: section.id, row: 'A', seat: label });
}

function renderView({ seats = [], admin = false, price = ProductPrice.create({ price: 14_00_00 }), categories = [standard, comfort, crew, unused], meta = {}, discount = 0, plan = {}, uitpasRequest }: {
    seats?: CartReservedSeat[];
    admin?: boolean;
    price?: ProductPrice;
    categories?: SeatingPlanCategory[];
    meta?: { orderMode?: WebshopOrderMode; paymentConfiguration?: PaymentConfiguration };
    discount?: number;
    plan?: Partial<SeatingPlan>;
    /** Links a UiTPAS event, and answers the request for its social tariff */
    uitpasRequest?: () => Promise<{ data: { prices: number[] } }>;
} = {}) {
    const seatingPlan = SeatingPlan.create({ sections: [section], categories, ...plan });
    const product = Product.create({ name: TranslatedString.create('Zaterdag'), type: ProductType.Ticket, prices: uitpasRequest ? [uitpasBasePrice, price] : [price], seatingPlanId: seatingPlan.id, uitpasEvent: uitpasRequest ? UitpasEventResponse.create({ url: 'https://example.com/event', name: 'Zaterdag' }) : null });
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
    const chosen = SeatingPlanCategory.create({ id: 'comfort', name: TranslatedString.create('Comfort'), price: 8_00_00, color: '#FFE600' });
    const { container } = renderView({ seats: [seat('1'), seat('2')], categories: [standard, chosen] });

    const dots = container.querySelectorAll<HTMLElement>('[data-testid="seat-category-legend"] .color');
    expect(dots[1].style.getPropertyValue('--color')).toBe('#FFE600');

    const selected = container.querySelectorAll('[data-testid="seat-button"]')[1];
    expect(getComputedStyle(selected, '::after').backgroundColor).toBe('rgb(255, 230, 0)');
    expect(getComputedStyle(selected).color).toBe('rgb(0, 0, 0)');
});

/** Three seats in the middle of the plan, on both sides an empty part */
function createMasterplan() {
    return SeatingMasterplan.create({
        zones: [SeatingMasterplanZone.create({ sectionId: section.id, width: 150, height: 60 })],
        elements: [SeatingMasterplanElement.create({ y: -120, width: 150, height: 40, label: TranslatedString.create('Podium'), landmark: true })],
    });
}

test('a customer chooses a seat by clicking on the masterplan', async () => {
    const { cartItem, container } = renderView({ plan: { masterplan: createMasterplan() } });
    const canvas = container.querySelector('canvas')!;
    await vi.waitFor(() => expect(canvas.getBoundingClientRect().height).toBeGreaterThan(100));
    // The first click can still go to the zone, when its seats are too small to choose
    await vi.waitFor(async () => {
        const seats = await clickEverywhere(canvas, () => cartItem.seats);
        expect(seats.length).toBeGreaterThan(0);
    }, { timeout: 10_000 });
    expect(cartItem.seats[0]).toMatchObject({ section: section.id, row: 'A' });
    // This seat is only for admins
    expect(cartItem.seats.map(s => s.seat)).not.toContain('3');
});

test.each([
    ['is drawn small', { width: 30 * 5, height: 6 * 7 }],
    ['has a lot of space between its seats', { width: 30 * 30, height: 6 * 40, seatGap: 60 }],
])('the seats are large enough to choose after a click on a zone that %s', async (_, size) => {
    const large = SeatingPlanSection.create({
        name: TranslatedString.create('Parterre'),
        rows: Array.from({ length: 6 }, (_, row) => SeatingPlanRow.create({ label: String(row + 1), seats: Array.from({ length: 30 }, (_, i) => SeatingPlanSeat.create({ label: String(i + 1), category: 'standard' })) })),
    });
    const balcony = SeatingPlanSection.create({ ...section, id: 'balcony', name: TranslatedString.create('Balkon') });
    const masterplan = SeatingMasterplan.create({ zones: [SeatingMasterplanZone.create({ sectionId: large.id, ...size }), SeatingMasterplanZone.create({ sectionId: balcony.id, y: -200, width: 90, height: 30 })] });
    const { cartItem, container } = renderView({ plan: { sections: [large, balcony], masterplan } });
    const canvas = container.querySelector('canvas')!;
    await vi.waitFor(() => expect(canvas.getBoundingClientRect().height).toBeGreaterThan(100));
    const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    // First the whole hall is visible, then the camera moves to the zone
    await wait(300);
    [...container.querySelectorAll('button')].find(b => b.textContent?.includes('Parterre'))!.click();
    await wait(1600);
    await clickEverywhere(canvas, () => cartItem.seats);
    expect(cartItem.seats.length).toBe(1);
});

test('a text for after zooming in is not in the overview, even when that already shows the numbers of the seats', async () => {
    const opacities = new Map<string, number>();
    const fillText = vi.spyOn(CanvasRenderingContext2D.prototype, 'fillText').mockImplementation(function (this: CanvasRenderingContext2D, text: string) {
        opacities.set(text, this.globalAlpha);
    });
    const masterplan = createMasterplan();
    masterplan.elements.push(SeatingMasterplanElement.create({ type: SeatingMasterplanElementType.Text, label: TranslatedString.create('Garderobe'), y: -70, width: 60, height: 14, fixed: true, labelVisibility: SeatingMasterplanLabelVisibility.ZoomedIn }));
    const { container } = renderView({ plan: { masterplan } });
    await expect.poll(() => opacities.get('1')).toBe(1);
    expect(opacities.get('Garderobe')).toBe(0);

    await userEvent.click(container.querySelector('.zoom-buttons button')!);
    await expect.poll(() => opacities.get('Garderobe')).toBe(1);
    fillText.mockRestore();
});

test('a seat you already chose keeps its color when the plan is drawn again', async () => {
    const { cartItem } = renderView({ seats: [seat('1')], plan: { masterplan: createMasterplan() } });
    const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    await wait(1000);
    const opacities: number[] = [];
    const fill = vi.spyOn(CanvasRenderingContext2D.prototype, 'fill').mockImplementation(function (this: CanvasRenderingContext2D) {
        opacities.push(this.globalAlpha);
    });
    cartItem.seats = [seat('1')];
    await wait(500);
    fill.mockRestore();
    expect(opacities.length).toBeGreaterThan(0);
    expect(opacities.filter(o => o < 1)).toEqual([]);
});

test('two fingers turn the masterplan, and the button of the whole hall turns it back', async () => {
    const { container } = renderView({ plan: { masterplan: createMasterplan() } });
    const canvas = container.querySelector('canvas')!;
    await vi.waitFor(() => expect(canvas.getBoundingClientRect().height).toBeGreaterThan(100));
    // The browser only knows the fingers of a real touch screen
    canvas.setPointerCapture = () => {};
    const touch = (type: string, pointerId: number, angle: number) => {
        const { left, top, width, height } = canvas.getBoundingClientRect();
        const radius = pointerId === 1 ? 60 : -60;
        canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, pointerType: 'touch', clientX: left + width / 2 + Math.cos(angle) * radius, clientY: top + height / 2 + Math.sin(angle) * radius }));
    };
    const turn = (degrees: number) => {
        [1, 2].forEach(id => touch('pointerdown', id, 0));
        for (let i = 1; i <= 30; i++) {
            [1, 2].forEach(id => touch('pointermove', id, degrees / 30 * i / 180 * Math.PI));
        }
        [1, 2].forEach(id => touch('pointerup', id, degrees / 180 * Math.PI));
    };
    /** Of everything that is drawn: the stage is above the seats, so an upright plan is higher than wide */
    const isUpright = () => {
        const { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
        const xs: number[] = [];
        const ys: number[] = [];
        for (let i = 3; i < data.length; i += 4) {
            if (data[i] > 200) {
                xs.push((i >> 2) % width);
                ys.push(Math.floor((i >> 2) / width));
            }
        }
        const getSize = (values: number[], length: number) => values.reduce((max, v) => Math.max(max, v), 0) - values.reduce((min, v) => Math.min(min, v), length);
        return getSize(ys, height) > getSize(xs, width);
    };
    await vi.waitFor(() => expect(isUpright()).toBe(true));

    // A small turn while zooming does not count
    turn(8);
    await new Promise(resolve => setTimeout(resolve, 600));
    expect(isUpright()).toBe(true);

    turn(100);
    await vi.waitFor(() => expect(isUpright()).toBe(false));
    await new Promise(resolve => setTimeout(resolve, 600));
    expect(isUpright()).toBe(false);

    container.querySelector<HTMLElement>('[data-testid="landmark-arrow"]')!.click();
    await vi.waitFor(() => expect(isUpright()).toBe(true), { timeout: 3000 });
});

test('the legend on the masterplan can be hidden and shown again', async () => {
    const { container } = renderView({ plan: { masterplan: createMasterplan() } });
    const getButton = (id: string) => container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;
    await vi.waitFor(() => expect(getButton('close-legend-button')).not.toBeNull());
    expect(getButton('open-legend-button').disabled).toBe(true);
    getButton('close-legend-button').click();
    await vi.waitFor(() => expect(getButton('open-legend-button').disabled).toBe(false));
    getButton('open-legend-button').click();
    await vi.waitFor(() => expect(getButton('open-legend-button').disabled).toBe(true));
});

/** Clicks from top to bottom in the middle, until a seat is chosen */
async function clickEverywhere(canvas: HTMLElement, getSeats: () => CartReservedSeat[]) {
    const { width, height } = canvas.getBoundingClientRect();
    for (let y = 10; y < height && !getSeats().length; y += 20) {
        await userEvent.click(canvas, { position: { x: width / 2, y } });
    }
    return getSeats();
}

test('with a keyboard the seats are in a list, that also names the stage', async () => {
    const { container } = renderView({ plan: { masterplan: createMasterplan() } });
    expect(container.querySelector('canvas')).not.toBeNull();
    (container.querySelector('[data-testid="seat-list-button"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(container.querySelectorAll('[data-testid="seat-button"]').length).toBe(3));
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.querySelector('.stage-name')?.textContent?.trim()).toBe('Podium');
});

test('without a place for every zone customers choose from the list', () => {
    const { container } = renderView({ plan: { masterplan: SeatingMasterplan.create({}) } });
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.querySelectorAll('[data-testid="seat-button"]').length).toBe(3);
    expect(container.querySelector('.stage-name')).toBeNull();
});

test('someone who chooses an accessible seat confirms it once for each kind, and only in a hall with a masterplan', async () => {
    const accessible = SeatingPlanSection.create({
        rows: [SeatingPlanRow.create({
            label: 'A',
            seats: [
                ...['1', '2'].map(label => SeatingPlanSeat.create({ label, category: 'standard', markings: [SeatMarkings.DisabledPerson] })),
                SeatingPlanSeat.create({ label: '3', category: 'standard', markings: [SeatMarkings.LimitedMobility] }),
            ],
        })],
    });
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const chooseAll = async (masterplan: SeatingMasterplan | null) => {
        confirm.mockClear();
        const { container, cartItem } = renderView({ plan: { sections: [accessible], masterplan, wheelchairPolicy: TranslatedString.create('With one companion') } });
        (container.querySelector('[data-testid="seat-list-button"]') as HTMLButtonElement | null)?.click();
        await vi.waitFor(() => expect(container.querySelectorAll('[data-testid="seat-button"]').length).toBe(3));
        for (const [index, button] of [...container.querySelectorAll<HTMLElement>('[data-testid="seat-button"]')].entries()) {
            button.click();
            await vi.waitFor(() => expect(cartItem.seats.some(s => s.seat === String(index + 1))).toBe(true));
        }
        return confirm.mock.calls.map(([options]) => (options as { description: string }).description);
    };

    const masterplan = SeatingMasterplan.create({ zones: [SeatingMasterplanZone.create({ sectionId: accessible.id })] });
    const descriptions = await chooseAll(masterplan);
    expect(descriptions).toHaveLength(2);
    expect(descriptions[0]).toBe('With one companion');
    expect(await chooseAll(null)).toEqual([]);
    confirm.mockRestore();
});
