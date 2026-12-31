import { TranslatedString } from '../TranslatedString.js';
import { STExpect } from '@stamhoofd/test-utils';
import {
    CartReservedSeat,
    ReservedSeat,
    SeatingPlan,
    SeatingPlanCategory,
    SeatingPlanRow,
    SeatingPlanSeat,
    SeatingPlanSection,
} from '../SeatingPlan.js';
import { RecordTextAnswer } from '../members/records/RecordAnswer.js';
import { RecordCategory } from '../members/records/RecordCategory.js';
import { RecordSettings, RecordType } from '../members/records/RecordSettings.js';
import { Cart } from './Cart.js';
import { Customer } from './Customer.js';
import { CustomerFieldRequirement } from './CustomerFieldRequirement.js';
import { CustomerSettings } from './CustomerSettings.js';
import { DiscountCode, SeatCategoryReference } from './DiscountCode.js';
import { CartItem, CartItemOption } from './CartItem.js';
import { Option, OptionMenu, Product, ProductPrice, ProductType } from './Product.js';
import { UitpasNumberAndPrice } from './UitpasNumberAndPrice.js';
import { UitpasEventResponse } from '../endpoints/UitpasEventsResponse.js';
import { Order, OrderData } from './Order.js';
import { TicketPublic } from './Ticket.js';
import { Webshop } from './Webshop.js';
import { WebshopMetaData, WebshopOrderMode } from './WebshopMetaData.js';

describe('Structure.CartItem', () => {
    /**
     * An ordinary product has no seating plan, even when its cart item contains
     * client-supplied seat data. Reject these seats regardless of their price:
     * neither a discount nor a surcharge may come from these unrelated seats.
     */
    it.each([-10_00_00, 10_00_00])(
        'rejects injected seats for products without a seating plan (%i)',
        (price) => {
            const product = Product.create({
                name: 'Ordinary product',
                prices: [ProductPrice.create({ price: 10_00_00 })],
            });
            const item = CartItem.create({
                product,
                productPrice: product.prices[0],
                seats: [CartReservedSeat.create({ price })],
            });
            const cart = Cart.create({ items: [item] });
            const webshop = Webshop.create({ products: [product] });

            expect(() => item.validate(webshop, cart)).toThrow(
                expect.objectContaining({ code: 'invalid_seats' }),
            );
        },
    );

    describe('amount', () => {
        it.each([
            [0, false],
            [-1, false],
            [0, true],
            [-1, true],
        ])('rejects amount %i (admin: %s)', (amount, admin) => {
            const product = Product.create({ name: 'Product' });
            const webshop = Webshop.create({ products: [product] });
            const item = CartItem.create({ product, productPrice: product.prices[0], amount });

            expect(() => item.validate(webshop, Cart.create({}), { admin })).toThrow(
                expect.objectContaining({ code: 'invalid_amount' }),
            );
        });

        it('sets a negative amount to 1 when the product can only be ordered once', () => {
            const product = Product.create({ name: 'Product', allowMultiple: false });
            const webshop = Webshop.create({ products: [product] });
            const item = CartItem.create({ product, productPrice: product.prices[0], amount: -10 });

            item.validate(webshop, Cart.create({}));
            expect(item.amount).toBe(1);
        });

        it('sets a negative amount to 1 when the product collects a customer per item', () => {
            const product = Product.create({ name: 'Ticket', enableCustomer: true });
            const webshop = Webshop.create({ products: [product] });
            const item = CartItem.create({
                product,
                productPrice: product.prices[0],
                amount: -10,
                customer: Customer.create({ firstName: 'John', lastName: 'Doe' }),
            });

            item.validate(webshop, Cart.create({}));
            expect(item.amount).toBe(1);
        });
    });

    it('can contain multiple options for the same multiple choice menu', () => {
        const optionA = Option.create({ name: 'A' });
        const optionB = Option.create({ name: 'B' });
        const optionMenu = OptionMenu.create({
            name: "Kies je extra's",
            multipleChoice: true,
            options: [optionA, optionB],
        });

        const product = Product.create({
            name: 'Test',
            optionMenus: [optionMenu],
        });

        const cartItem = CartItem.create({
            product: product,
            productPrice: product.prices[0],
            options: [
                CartItemOption.create({ optionMenu, option: optionA }),
                CartItemOption.create({ optionMenu, option: optionB }),
            ],
        });

        const webshop = Webshop.create({
            products: [product],
        });
        expect(() => cartItem.validate(webshop, Cart.create({}))).not.toThrow();
    });

    it('can not contain multiple options for the same multiple choice menu', () => {
        const optionA = Option.create({ name: 'A' });
        const optionB = Option.create({ name: 'B' });
        const optionMenu = OptionMenu.create({
            name: "Kies je extra's",
            multipleChoice: false,
            options: [optionA, optionB],
        });

        const product = Product.create({
            name: 'Test',
            optionMenus: [optionMenu],
        });

        const cartItem = CartItem.create({
            product: product,
            productPrice: product.prices[0],
            options: [
                CartItemOption.create({ optionMenu, option: optionA }),
                CartItemOption.create({ optionMenu, option: optionB }),
            ],
        });

        const webshop = Webshop.create({
            products: [product],
        });
        expect(() => cartItem.validate(webshop, Cart.create({}))).toThrow();
    });

    describe('extra costs of options and seats', () => {
        it.each([
            { allowCustomPrice: true, customPriceIncludesExtraCosts: true, expected: 20_00_00 },
            { allowCustomPrice: true, customPriceIncludesExtraCosts: false, expected: 28_00_00 },
            // The setting only applies to a price the customer chooses
            { allowCustomPrice: false, customPriceIncludesExtraCosts: true, expected: 28_00_00 },
        ])(
            'charges $expected (allowCustomPrice: $allowCustomPrice, customPriceIncludesExtraCosts: $customPriceIncludesExtraCosts)',
            ({ allowCustomPrice, customPriceIncludesExtraCosts, expected }) => {
                const option = Option.create({ name: 'Drink', price: 3_00_00 });
                const optionMenu = OptionMenu.create({ name: 'Extras', options: [option] });
                const product = Product.create({
                    name: 'Ticket',
                    seatingPlanId: 'seating-plan',
                    optionMenus: [optionMenu],
                    prices: [
                        ProductPrice.create({
                            price: 20_00_00,
                            allowCustomPrice,
                            customPriceIncludesExtraCosts,
                        }),
                    ],
                });
                const item = CartItem.create({
                    product,
                    productPrice: product.prices[0],
                    options: [CartItemOption.create({ optionMenu, option })],
                    seats: [CartReservedSeat.create({ price: 5_00_00 })],
                });

                item.calculatePrices(Cart.create({ items: [item] }));

                expect(item.getPriceWithoutDiscounts()).toBe(expected);
            },
        );

        it('also drops negative extra costs', () => {
            const option = Option.create({ name: 'No drink', price: -3_00_00 });
            const optionMenu = OptionMenu.create({ name: 'Extras', options: [option] });
            const product = Product.create({
                name: 'Ticket',
                seatingPlanId: 'seating-plan',
                optionMenus: [optionMenu],
                prices: [
                    ProductPrice.create({
                        price: 20_00_00,
                        allowCustomPrice: true,
                        customPriceIncludesExtraCosts: true,
                    }),
                ],
            });
            const item = CartItem.create({
                product,
                productPrice: product.prices[0],
                options: [CartItemOption.create({ optionMenu, option })],
                seats: [CartReservedSeat.create({ price: -5_00_00 })],
            });

            item.calculatePrices(Cart.create({ items: [item] }));

            expect(item.getPriceWithoutDiscounts()).toBe(20_00_00);
        });
    });

    describe('UiTPAS social tariff on the extra costs of options and seats', () => {
        /**
         * Two tickets of € 20 with a social tariff of € 4, an option of € 10 and a seat of € 5 for the first one
         */
        function createItem({
            reduces = true,
            discount = 80_00,
            linked = false,
            optionPrice = 10_00_00,
        }) {
            const basePrice = ProductPrice.create({ name: 'Regular', price: 20_00_00 });
            const uitpasPrice = ProductPrice.create({
                name: 'UiTPAS',
                price: 4_00_00,
                uitpasBaseProductPriceId: basePrice.id,
                uitpasReducesExtraCosts: reduces,
                uitpasExtraCostsDiscount: discount,
            });
            const option = Option.create({ name: 'Dinner', price: optionPrice });
            const optionMenu = OptionMenu.create({ name: 'Extras', options: [option] });
            const product = Product.create({
                name: 'Ticket',
                seatingPlanId: 'seating-plan',
                optionMenus: [optionMenu],
                prices: [basePrice, uitpasPrice],
                uitpasEvent: linked
                    ? UitpasEventResponse.create({ url: 'https://example.com/event', name: 'Play' })
                    : null,
            });
            return CartItem.create({
                product,
                productPrice: uitpasPrice,
                amount: 2,
                options: [CartItemOption.create({ optionMenu, option })],
                seats: [
                    CartReservedSeat.create({ seat: '1', price: 5_00_00 }),
                    CartReservedSeat.create({ seat: '2', price: 0 }),
                ],
                uitpasNumbers: ['0900000095902', '0900000095903'].map((uitpasNumber) =>
                    UitpasNumberAndPrice.create({ uitpasNumber, price: 4_00_00 }),
                ),
            });
        }

        function calculate(item: CartItem) {
            item.calculatePrices(Cart.create({ items: [item] }));
            return item.calculatedPrices.map((p) => p.price);
        }

        it.each([
            { name: 'disabled', options: { reduces: false }, expected: [19_00_00, 14_00_00] },
            {
                name: 'disabled with an event',
                options: { reduces: false, linked: true },
                expected: [19_00_00, 14_00_00],
            },
            { name: '80% discount', options: {}, expected: [7_00_00, 6_00_00] },
            { name: '50% discount', options: { discount: 50_00 }, expected: [11_50_00, 9_00_00] },
            { name: 'no discount', options: { discount: 0 }, expected: [19_00_00, 14_00_00] },
            // € 0.198 for the option
            {
                name: 'rounded to cents',
                options: { optionPrice: 99_00 },
                expected: [5_20_00, 4_20_00],
            },
            // The ratio between the base price and its tariff, until UiTPAS calculated the tariff
            {
                name: 'estimate with an event',
                options: { linked: true, discount: 0 },
                expected: [7_00_00, 6_00_00],
            },
        ])('$name', ({ options, expected }) => {
            expect(calculate(createItem(options))).toEqual(expected);
        });

        it('uses the tariff of UiTPAS until the options or seats change', () => {
            const item = createItem({ linked: true });
            for (const [index, price] of [8_75_00, 7_50_00].entries()) {
                item.uitpasNumbers[index].price = price;
                item.uitpasNumbers[index].regularPrice = item.getUitpasRegularPrice(index);
            }
            expect(item.uitpasNumbers.map((n) => n.regularPrice)).toEqual([35_00_00, 30_00_00]);
            expect(calculate(item)).toEqual([8_75_00, 7_50_00]);

            // Only the first ticket gets a different seat: an estimate with the 25% of this number, instead of 20%
            item.seats[0].price = 1_00_00;
            expect(item.getUitpasTariff(0)).toBeNull();
            expect(calculate(item)).toEqual([7_75_00, 7_50_00]);
            expect(item.getExtraCost(5_00_00)).toBe(1_25_00);
        });

        it('uses the tariff of UiTPAS for the unit price, without the seat', () => {
            const item = createItem({ linked: true });
            for (const [index, price] of [8_75_00, 7_50_00].entries()) {
                item.uitpasNumbers[index].price = price;
                item.uitpasNumbers[index].regularPrice = item.getUitpasRegularPrice(index);
            }
            calculate(item);
            expect(item.unitPrice).toBe(7_50_00);
        });

        it('ignores that the tariffs are rounded to cents when comparing numbers', () => {
            const item = createItem({ linked: true });
            for (const [index, [price, regularPrice]] of [
                [3_13_00, 12_50_00],
                [4_38_00, 17_50_00],
            ].entries()) {
                item.uitpasNumbers[index].price = price;
                item.uitpasNumbers[index].regularPrice = regularPrice;
            }
            expect(item.getExtraCost(5_00_00)).toBe(1_25_00);
        });

        it('has no tariff as long as no number is entered', () => {
            const item = createItem({ linked: true, reduces: false });
            item.uitpasNumbers[0] = UitpasNumberAndPrice.create({
                uitpasNumber: '',
                price: 20_00_00,
            });

            expect(calculate(item)).toEqual([19_00_00, 14_00_00]);
        });

        it('ignores a discount for larger amounts', () => {
            const item = createItem({ reduces: false });
            item.productPrice.discountPrice = 1_00_00;
            item.productPrice.discountAmount = 2;

            expect(calculate(item)).toEqual([19_00_00, 14_00_00]);
        });

        it('gives a ticket the price that was paid for it', () => {
            const item = createItem({});
            item.product.type = ProductType.Ticket;
            const cart = Cart.create({ items: [item] });
            item.calculatePrices(cart);
            const getPrice = (index: number, seat: CartReservedSeat | null) =>
                TicketPublic.create({ secret: '', index, total: 2, seat, items: [item] }).getPrice(
                    Order.create({ id: 'order', webshopId: 'w', data: OrderData.create({ cart }) }),
                );

            expect(getPrice(1, item.seats[0])).toBe(7_00_00);
            expect(getPrice(2, item.seats[1])).toBe(6_00_00);

            item.seats = [];
            expect(getPrice(2, null)).toBe(6_00_00);
        });

        it('forgets the tariff when the number changes', () => {
            const item = createItem({ linked: true });
            item.uitpasNumbers[0].price = 8_75_00;
            item.uitpasNumbers[0].regularPrice = item.getUitpasRegularPrice(0);

            item.setUitpasNumber(0, item.uitpasNumbers[0].uitpasNumber);
            expect(calculate(item)).toEqual([8_75_00, 6_00_00]);

            item.setUitpasNumber(0, '0900000095904');
            expect(calculate(item)).toEqual([7_00_00, 6_00_00]);
        });

        it('shows the general extra costs when the tariffs of the numbers differ', () => {
            const item = createItem({ linked: true });
            item.uitpasNumbers[0].price = 8_75_00;
            item.uitpasNumbers[0].regularPrice = item.getUitpasRegularPrice(0);

            expect(item.getExtraCost(5_00_00)).toBe(1_00_00);
        });

        it('keeps the tariff of every number when tickets are split and grouped', () => {
            const item = createItem({ linked: true });
            for (const [index, price] of [8_75_00, 7_50_00].entries()) {
                item.uitpasNumbers[index].price = price;
                item.uitpasNumbers[index].regularPrice = item.getUitpasRegularPrice(index);
            }
            const cart = Cart.create({ items: [item] });

            cart.splitIntoUnits();
            expect(cart.items.map(calculate)).toEqual([[8_75_00], [7_50_00]]);
            expect(cart.grouped().items.map(calculate)).toEqual([[8_75_00, 7_50_00]]);
        });

        describe('when the setting changes after UiTPAS calculated the tariff', () => {
            it('does not add the extra costs to a tariff that already includes them', () => {
                const item = createItem({ linked: true, reduces: false });
                item.uitpasNumbers[0].price = 8_75_00;
                item.uitpasNumbers[0].regularPrice = 35_00_00;

                expect(calculate(item)).toEqual([19_00_00, 14_00_00]);
            });

            it('keeps the tariff of the base price without extra costs', () => {
                const item = createItem({ linked: true, optionPrice: 0 });
                item.uitpasNumbers[0].price = 6_00_00;
                item.uitpasNumbers[1].price = 6_00_00;

                // The first ticket has a seat with an extra cost: an estimate of € 4 + 20% of € 5
                expect(calculate(item)).toEqual([5_00_00, 6_00_00]);
            });
        });
    });

    describe('UiTPAS numbers', () => {
        const basePrice = ProductPrice.create({ name: 'Regular', price: 20_00_00 });
        const uitpasPrice = ProductPrice.create({
            name: 'UiTPAS',
            price: 4_00_00,
            uitpasBaseProductPriceId: basePrice.id,
        });
        const product = Product.create({ name: 'Play', prices: [basePrice, uitpasPrice] });

        function createItem(uitpasNumbers: string[]) {
            return CartItem.create({
                product,
                productPrice: uitpasPrice,
                amount: uitpasNumbers.length,
                uitpasNumbers: uitpasNumbers.map((uitpasNumber) =>
                    UitpasNumberAndPrice.create({ uitpasNumber, price: 4_00_00 }),
                ),
            });
        }

        it('reports the position of an invalid number', () => {
            expect(() => createItem(['0900011354819', '123']).validateUitpasNumbers()).toThrow(
                expect.objectContaining({
                    errors: [expect.objectContaining({ field: 'uitpasNumbers.1' })],
                }),
            );
        });

        it('rejects the same number in two items, also without a UiTPAS event', () => {
            const cart = Cart.create({
                items: [createItem(['0900011354819']), createItem(['0900011354819'])],
            });
            cart.items[1].options = [
                CartItemOption.create({
                    optionMenu: OptionMenu.create({ options: [] }),
                    option: Option.create({ name: 'Different item' }),
                }),
            ];

            expect(() => cart.validateUitpasNumbers()).toThrow(
                expect.objectContaining({ code: 'duplicate_uitpas_numbers' }),
            );
        });

        it('does not write the full number to audit logs', () => {
            const item = createItem(['0900011354819']);

            expect(item.getDiffValue()).toContain('•••819');
            expect(item.getDiffValue().replace(/\s/g, '')).not.toContain('0900011354819');
        });
    });

    it('rejects an option of a multiple choice menu that is chosen twice', () => {
        const option = Option.create({ name: 'Voucher', price: -5_00_00 });
        const optionMenu = OptionMenu.create({ multipleChoice: true, options: [option] });
        const product = Product.create({ name: 'Play', optionMenus: [optionMenu] });
        const webshop = Webshop.create({ products: [product] });
        const chosen = () => CartItemOption.create({ optionMenu, option });
        const createItem = (options: CartItemOption[]) =>
            CartItem.create({ product, productPrice: product.prices[0], options });

        expect(() => createItem([chosen()]).refresh(webshop)).not.toThrow();
        expect(() => createItem([chosen(), chosen()]).refresh(webshop)).toThrow(
            expect.objectContaining({ code: 'option_unavailable' }),
        );
    });

    it('accepts the same option in a copied menu', () => {
        const options = [Option.create({ name: 'Water' }), Option.create({ name: 'Cola' })];
        // Copying a menu in the dashboard only changes the id of the menu
        const optionMenus = [OptionMenu.create({ options }), OptionMenu.create({ options })];
        const product = Product.create({ name: 'Meal', optionMenus });
        const item = CartItem.create({
            product,
            productPrice: product.prices[0],
            options: optionMenus.map((optionMenu) =>
                CartItemOption.create({ optionMenu, option: options[0] }),
            ),
        });

        expect(() => item.refresh(Webshop.create({ products: [product] }))).not.toThrow();
        expect(item.options).toHaveLength(2);
    });

    describe('refresh with allowCustomPrice', () => {
        const suggestedPrice = 5_00_00;

        function buildWebshop({ allowCustomPrice }: { allowCustomPrice: boolean }) {
            const productPrice = ProductPrice.create({
                name: 'Support us',
                price: suggestedPrice,
                allowCustomPrice,
            });
            const product = Product.create({
                name: 'Donation',
                prices: [productPrice],
            });
            const webshop = Webshop.create({
                products: [product],
            });
            return { webshop, product, productPrice };
        }

        function buildCartItem(product: Product, price: number) {
            const cartItem = CartItem.create({
                product,
                productPrice: product.prices[0].clone(),
            });
            cartItem.productPrice.price = price;
            return cartItem;
        }

        it('keeps the chosen price and does not mutate the webshop structure', () => {
            const { webshop, product, productPrice } = buildWebshop({ allowCustomPrice: true });
            const cartItem = buildCartItem(product, 10_00_00);

            cartItem.refresh(webshop);

            expect(cartItem.productPrice.price).toBe(10_00_00);
            expect(cartItem.productPrice).not.toBe(productPrice);
            expect(productPrice.price).toBe(suggestedPrice);
        });

        it('keeps the boundary values', () => {
            const { webshop, product } = buildWebshop({ allowCustomPrice: true });

            const minimumItem = buildCartItem(product, ProductPrice.customPriceMinimum);
            minimumItem.refresh(webshop);
            expect(minimumItem.productPrice.price).toBe(ProductPrice.customPriceMinimum);

            const maximumItem = buildCartItem(product, ProductPrice.customPriceMaximum);
            maximumItem.refresh(webshop);
            expect(maximumItem.productPrice.price).toBe(ProductPrice.customPriceMaximum);
        });

        it('rounds the chosen price to whole cents', () => {
            const { webshop, product } = buildWebshop({ allowCustomPrice: true });
            const cartItem = buildCartItem(product, 10_00_49);

            cartItem.refresh(webshop);

            expect(cartItem.productPrice.price).toBe(10_00_00);
        });

        it('clamps a price below the minimum to the minimum', () => {
            const { webshop, product } = buildWebshop({ allowCustomPrice: true });
            const cartItem = buildCartItem(product, 50_00);

            cartItem.refresh(webshop);

            expect(cartItem.productPrice.price).toBe(ProductPrice.customPriceMinimum);
        });

        it('clamps a price above the maximum to the maximum', () => {
            const { webshop, product } = buildWebshop({ allowCustomPrice: true });
            const cartItem = buildCartItem(product, ProductPrice.customPriceMaximum + 1_00);

            cartItem.refresh(webshop);

            expect(cartItem.productPrice.price).toBe(ProductPrice.customPriceMaximum);
        });

        it('ignores a tampered price when allowCustomPrice is disabled', () => {
            const { webshop, product } = buildWebshop({ allowCustomPrice: false });
            const cartItem = buildCartItem(product, 1_00);

            cartItem.refresh(webshop);

            expect(cartItem.productPrice.price).toBe(suggestedPrice);
        });

        it('ignores a tampered customPriceIncludesExtraCosts', () => {
            const { webshop, product } = buildWebshop({ allowCustomPrice: true });
            const cartItem = buildCartItem(product, 10_00_00);
            cartItem.productPrice.customPriceIncludesExtraCosts = true;

            cartItem.refresh(webshop);

            expect(cartItem.productPrice.customPriceIncludesExtraCosts).toBe(false);
        });

        it('createDefault clones the product price so edits do not mutate the webshop structure', () => {
            const { webshop, product, productPrice } = buildWebshop({ allowCustomPrice: true });
            const cartItem = CartItem.createDefault(product, Cart.create({}), webshop, {
                admin: false,
            });

            expect(cartItem.productPrice).not.toBe(productPrice);
            cartItem.productPrice.price = 20_00_00;
            expect(productPrice.price).toBe(suggestedPrice);
        });

        it('does not merge cart items with a different custom price', () => {
            const { product } = buildWebshop({ allowCustomPrice: true });
            const cart = Cart.create({});

            cart.addItem(buildCartItem(product, 20_00_00));
            cart.addItem(buildCartItem(product, 5_00_00));

            expect(cart.items).toHaveLength(2);
            expect(cart.items.map((i) => i.productPrice.price)).toEqual([20_00_00, 5_00_00]);
        });

        it('merges cart items with the same custom price', () => {
            const { product } = buildWebshop({ allowCustomPrice: true });
            const cart = Cart.create({});

            cart.addItem(buildCartItem(product, 20_00_00));
            cart.addItem(buildCartItem(product, 20_00_00));

            expect(cart.items).toHaveLength(1);
            expect(cart.items[0].amount).toBe(2);
            expect(cart.items[0].productPrice.price).toBe(20_00_00);
        });
    });

    describe('per-item customer', () => {
        function buildWebshop(settings?: Partial<CustomerSettings>) {
            const product = Product.create({
                name: 'Ticket',
                enableCustomer: true,
                customerSettings: settings ? CustomerSettings.create(settings) : null,
            });
            const webshop = Webshop.create({ products: [product] });
            return { webshop, product };
        }

        function buildCartItem(product: Product, customer: Customer | null, amount = 1) {
            return CartItem.create({ product, productPrice: product.prices[0], amount, customer });
        }

        it('requires a customer with a name and forces amount 1', () => {
            const { webshop, product } = buildWebshop();
            const cart = Cart.create({});

            expect(() => buildCartItem(product, null).validate(webshop, cart)).toThrow(/customer/i);
            expect(() =>
                buildCartItem(
                    product,
                    Customer.create({ firstName: 'J', lastName: 'Doe' }),
                ).validate(webshop, cart),
            ).toThrow(/first name/i);

            const item = buildCartItem(
                product,
                Customer.create({ firstName: 'John', lastName: 'Doe', email: 'john@example.com' }),
                3,
            );
            item.validate(webshop, cart);
            expect(item.amount).toBe(1);
            // Email is disabled by default: only the name is kept
            expect(item.customer!.email).toBe('');
        });

        it('applies the product customer settings', () => {
            const { webshop, product } = buildWebshop({ email: CustomerFieldRequirement.Required });
            const cart = Cart.create({});

            expect(() =>
                buildCartItem(
                    product,
                    Customer.create({ firstName: 'John', lastName: 'Doe' }),
                ).validate(webshop, cart),
            ).toThrow(/email/i);
            expect(() =>
                buildCartItem(
                    product,
                    Customer.create({
                        firstName: 'John',
                        lastName: 'Doe',
                        email: 'john@example.com',
                    }),
                ).validate(webshop, cart),
            ).not.toThrow();
        });

        it('validates the inline record category', () => {
            const record = RecordSettings.create({
                name: TranslatedString.create('Allergieën'),
                type: RecordType.Text,
                required: true,
            });
            const { webshop, product } = buildWebshop({
                recordCategory: RecordCategory.create({
                    name: TranslatedString.create('Extra'),
                    records: [record],
                }),
            });
            const cart = Cart.create({});
            const item = buildCartItem(
                product,
                Customer.create({ firstName: 'John', lastName: 'Doe' }),
            );

            expect(() => item.validate(webshop, cart)).toThrow();

            item.recordAnswers.set(
                record.id,
                RecordTextAnswer.create({ settings: record, value: 'Noten' }),
            );
            expect(() => item.validate(webshop, cart)).not.toThrow();
        });

        it('lets an admin save a participant without answers to the current questions', () => {
            const record = RecordSettings.create({
                name: TranslatedString.create('Allergieën'),
                type: RecordType.Text,
                required: true,
            });
            const { webshop, product } = buildWebshop({
                recordCategory: RecordCategory.create({
                    name: TranslatedString.create('Extra'),
                    records: [record],
                }),
            });
            const item = buildCartItem(
                product,
                Customer.create({ firstName: 'John', lastName: 'Doe' }),
            );

            expect(() => item.validate(webshop, Cart.create({}), { admin: true })).not.toThrow();
        });

        it('lets an admin keep items that were ordered before details were collected per item', () => {
            const { webshop, product } = buildWebshop();

            // An older order: 4 tickets in one item, without a participant
            const item = buildCartItem(product, null, 4);
            expect(() => item.validate(webshop, Cart.create({}), { admin: true })).not.toThrow();
            expect(item.amount).toBe(4);

            // Filling in a participant does not drop the other tickets
            const withCustomer = buildCartItem(
                product,
                Customer.create({ firstName: 'John', lastName: 'Doe' }),
                4,
            );
            withCustomer.validate(webshop, Cart.create({}), { admin: true });
            expect(withCustomer.amount).toBe(4);
        });

        it('clears the customer when the product does not collect one', () => {
            const product = Product.create({ name: 'Ticket' });
            const webshop = Webshop.create({ products: [product] });
            const item = buildCartItem(
                product,
                Customer.create({ firstName: 'John', lastName: 'Doe' }),
                2,
            );

            item.validate(webshop, Cart.create({}));
            expect(item.customer).toBeNull();
            expect(item.amount).toBe(2);
        });

        it('never merges people into one cart item, and keeps the customer out of the product code used for totals', () => {
            const { product } = buildWebshop();
            const cart = Cart.create({});
            const john = buildCartItem(
                product,
                Customer.create({ firstName: 'John', lastName: 'Doe' }),
            );
            cart.addItem(john);
            cart.addItem(
                buildCartItem(product, Customer.create({ firstName: 'Jane', lastName: 'Doe' })),
            );
            // Same name twice: still two people
            cart.addItem(
                buildCartItem(product, Customer.create({ firstName: 'John', lastName: 'Doe' })),
            );

            expect(cart.items).toHaveLength(3);
            expect(cart.items.every((i) => i.amount === 1)).toBe(true);
            expect(cart.items[1].codeWithoutFields).toBe(john.codeWithoutFields);
            expect(product.isUnique).toBe(false);
        });
    });

    /**
     * Cart items and orders are shown without their webshop (e.g. in the order email), so the snapshot of a product
     * that follows the order mode stores the result
     */
    describe('product snapshot with allowMultiple null', () => {
        function createItem(orderMode: WebshopOrderMode) {
            const product = Product.create({
                name: 'Ticket',
                allowMultiple: null,
                prices: [ProductPrice.create({ price: 5_0000 })],
            });
            const webshop = Webshop.create({
                meta: WebshopMetaData.create({ orderMode }),
                products: [product],
            });
            const item = CartItem.createDefault(product, Cart.create({}), webshop, {
                admin: false,
            });
            return { product, webshop, item };
        }

        it('shows no amount when ordering one at a time', () => {
            const { item, webshop } = createItem(WebshopOrderMode.Single);
            expect(item.product.allowMultiple).toBe(false);
            expect(item.formattedAmount).toBe('');

            item.refresh(webshop);
            expect(item.formattedAmount).toBe('');
        });

        it('shows the amount when several pieces can be ordered', () => {
            const { item } = createItem(WebshopOrderMode.Cart);
            expect(item.product.allowMultiple).toBe(true);
            expect(item.formattedAmount).toBe('1');
        });

        it('leaves the webshop product unchanged and picks up changes made to it in place', () => {
            const { item, product, webshop } = createItem(WebshopOrderMode.Single);
            expect(product.allowMultiple).toBeNull();

            // The dashboard updates its webshop in place (deepSet), keeping the product instances
            product.name = 'Nieuwe naam';
            item.refresh(webshop);
            expect(item.product.name).toBe('Nieuwe naam');
            expect(item.product.allowMultiple).toBe(false);
        });
    });

    describe('getTicketAnswers', () => {
        const createRecord = (name: string, options: { sensitive?: boolean } = {}) =>
            RecordSettings.create({
                name: TranslatedString.create(name),
                type: RecordType.Text,
                ...options,
            });
        const number = createRecord('Student number');
        const diet = createRecord('Diet');
        const empty = createRecord('Empty');
        const medical = createRecord('Medical', { sensitive: true });

        const createItem = () => {
            const product = Product.create({
                name: 'Ticket',
                type: ProductType.Ticket,
                enableCustomer: true,
                customerSettings: CustomerSettings.create({
                    recordCategory: RecordCategory.create({
                        records: [number, diet, empty, medical],
                    }),
                }),
            });
            const item = CartItem.create({
                product: product.clone(),
                productPrice: product.prices[0],
                recordAnswers: new Map(
                    [number, diet, empty, medical].map((settings) => [
                        settings.id,
                        RecordTextAnswer.create({
                            settings,
                            value: settings === empty ? null : 'Answer ' + settings.name,
                        }),
                    ]),
                ),
            });
            return { item, product, webshop: Webshop.create({ products: [product] }) };
        };

        const answerTo = (settings: RecordSettings) => ({
            id: settings.id,
            name: settings.name.toString(),
            value: 'Answer ' + settings.name,
        });

        it('has all answers, except empty and sensitive ones', () => {
            const { item, webshop } = createItem();
            expect(item.getTicketAnswers(webshop)).toEqual([answerTo(number), answerTo(diet)]);
            // The webshop is not loaded yet: the product as it was ordered
            expect(item.getTicketAnswers(null)).toEqual([answerTo(number), answerTo(diet)]);
        });

        it('hides an answer when the question became sensitive', () => {
            const { item, product, webshop } = createItem();
            const category = product.customerSettings!.recordCategory!;
            category.records = category.records.map((r) =>
                r.id === diet.id ? r.patch({ sensitive: true }) : r,
            );
            expect(item.getTicketAnswers(webshop)).toEqual([answerTo(number)]);
        });

        it('never shows an answer to a question that was sensitive when it was answered', () => {
            const { item, product, webshop } = createItem();
            const question = product.customerSettings!.recordCategory!.records.find(
                (r) => r.id === medical.id,
            )!;
            product.customerSettings!.recordCategory!.records = [
                question.patch({ sensitive: false }),
            ];

            expect(product.ticketRecords).toHaveLength(1);
            expect(item.getTicketAnswers(webshop)).toEqual([]);
        });
    });

    describe('Seats only for administrators', () => {
        const wheelchair = SeatingPlanCategory.create({ id: '2', adminOnly: true });
        const plan = SeatingPlan.create({
            requireOptimalReservation: false,
            categories: [SeatingPlanCategory.create({ id: '1' }), wheelchair],
            sections: [
                SeatingPlanSection.create({
                    rows: [
                        SeatingPlanRow.create({
                            label: 'A',
                            seats: ['1', '1', '2', '2'].map((category, index) =>
                                SeatingPlanSeat.create({ label: `${index + 1}`, category }),
                            ),
                        }),
                    ],
                }),
            ],
        });
        // The ids of categories are the same in every seating plan
        const otherPlan = SeatingPlan.create({ categories: [wheelchair] });
        const getSeat = (seat: string) => ({ section: plan.sections[0].id, row: 'A', seat });
        const product = Product.create({
            seatingPlanId: plan.id,
            reservedSeats: [ReservedSeat.create(getSeat('4'))],
        });
        const webshop = Webshop.create({
            products: [product],
            meta: WebshopMetaData.create({ seatingPlans: [plan, otherPlan] }),
        });
        const getCode = (seatingPlanId: string) =>
            DiscountCode.create({
                code: 'SEATS',
                unlockedSeatCategories: [
                    SeatCategoryReference.create({ seatingPlanId, categoryId: '2' }),
                ],
            });
        const choose = (seat: string, options: { webshop?: Webshop; admin?: boolean } = {}) => {
            const item = CartItem.create({
                product,
                productPrice: product.prices[0],
                seats: [CartReservedSeat.create(getSeat(seat))],
            });
            item.validate(options.webshop ?? webshop, Cart.create({}), {
                refresh: true,
                admin: options.admin ?? false,
                validateSeats: true,
            });
        };
        const unavailable = STExpect.errorWithCode('seats_unavailable');

        it('can only be chosen by an administrator, when they are free', () => {
            expect(() => choose('1')).not.toThrow();
            expect(() => choose('3')).toThrow(unavailable);
            expect(() => choose('4')).toThrow(unavailable);
            expect(() => choose('3', { admin: true })).not.toThrow();
            expect(() => choose('4', { admin: true })).toThrow(unavailable);
        });

        it('can be chosen with a code that unlocks their category', () => {
            const unlocked = webshop.withUnlocked([getCode(plan.id)]);
            expect(() => choose('3', { webshop: unlocked })).not.toThrow();
            expect(() => choose('4', { webshop: unlocked })).toThrow(unavailable);
            expect(product.getRemainingSeats(webshop, false)).toBe(2);
            expect(product.getRemainingSeats(unlocked, false)).toBe(3);

            const other = webshop.withUnlocked([getCode(otherPlan.id)]);
            expect(() => choose('3', { webshop: other })).toThrow(unavailable);
            // The original webshop is not changed
            expect(plan.categories[1].adminOnly).toBe(true);
        });
    });
});
