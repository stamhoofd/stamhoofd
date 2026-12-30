import { Cart } from './Cart.js';
import { CartItem, CartItemOption } from './CartItem.js';
import { CartStockHelper } from './CartStockHelper.js';
import { Category } from './Category.js';
import { OrderedAmount, OrderLimit, OrderLimitSelection } from './OrderLimit.js';
import { Option, OptionMenu, Product, ProductPrice, ProductType } from './Product.js';
import { Webshop } from './Webshop.js';
import { WebshopMetaData } from './WebshopMetaData.js';

describe('Structure.CartStockHelper', () => {
    /**
     * Cart items with a negative amount are rejected by CartItem.validate, but the stock calculations must not
     * count them either: otherwise they would free up stock for the other items in the cart.
     */
    describe('ignores items with a negative amount in the cart', () => {
        function setup() {
            const option = Option.create({ name: 'Option', stock: 2 });
            const optionMenu = OptionMenu.create({ name: 'Menu', options: [option] });
            const productPrice = ProductPrice.create({ name: 'Price', price: 5_0000, stock: 2 });
            const product = Product.create({
                name: 'Product',
                stock: 2,
                maxPerOrder: 2,
                prices: [productPrice],
                optionMenus: [optionMenu],
            });
            const webshop = Webshop.create({ products: [product] });

            const createItem = (amount: number) =>
                CartItem.create({
                    product,
                    productPrice,
                    amount,
                    options: [CartItemOption.create({ optionMenu, option })],
                });
            const negative = createItem(-10);
            const item = createItem(12);
            const cart = Cart.create({ items: [negative, item] });
            const data = {
                oldItem: item,
                cart,
                product,
                webshop,
                admin: false,
                amount: item.amount,
            };

            return { data, option, productPrice };
        }

        it('for the product stock', () => {
            const { data } = setup();
            expect(CartStockHelper.getProductStock(data)?.remaining).toBe(2);
        });

        it('for the price stock', () => {
            const { data, productPrice } = setup();
            expect(CartStockHelper.getPriceStock({ ...data, productPrice })?.remaining).toBe(2);
        });

        it('for the option stock', () => {
            const { data, option } = setup();
            expect(CartStockHelper.getOptionStock({ ...data, option })?.remaining).toBe(2);
        });

        it('for the maximum per order', () => {
            const { data } = setup();
            expect(CartStockHelper.getOrderMaximum(data)?.remaining).toBe(2);
        });
    });

    describe('order limits', () => {
        function setup({
            ordered = 0,
            selection = null,
        }: {
            ordered?: number;
            selection?: { products?: string[]; category?: boolean } | null;
        } = {}) {
            const first = Product.create({ name: 'First', type: ProductType.Ticket });
            const second = Product.create({ name: 'Second', type: ProductType.Ticket });
            const third = Product.create({ name: 'Third', type: ProductType.Ticket });
            const products = [first, second, third];
            const category = Category.create({
                name: 'Category',
                productIds: [first.id, second.id],
            });
            const limit = OrderLimit.create({
                maximum: 2,
                selection:
                    selection &&
                    OrderLimitSelection.create({
                        productIds: products
                            .filter((p) => selection.products?.includes(p.name))
                            .map((p) => p.id),
                        categoryIds: selection.category ? [category.id] : [],
                    }),
            });
            const webshop = Webshop.create({
                products,
                categories: [category],
                meta: WebshopMetaData.create({ orderLimits: [limit] }),
                orderedAmounts: ordered
                    ? [OrderedAmount.create({ productId: second.id, amount: ordered })]
                    : [],
            });
            const createItem = (product: Product, amount: number) =>
                CartItem.create({ product, productPrice: product.prices[0], amount });
            const getRemaining = (product: Product, items: CartItem[] = [], oldItem?: CartItem) =>
                CartStockHelper.getOrderLimits({
                    cart: Cart.create({ items }),
                    product,
                    webshop,
                    admin: false,
                    oldItem,
                }).map((d) => d.remaining);
            return { webshop, first, second, third, createItem, getRemaining };
        }

        it('counts all products in the cart, except the item that is edited', () => {
            const { first, second, createItem, getRemaining } = setup();
            const oldItem = createItem(second, 1);
            const items = [createItem(first, 1), oldItem];

            expect(getRemaining(second, items)).toEqual([0]);
            expect(getRemaining(second, items, oldItem)).toEqual([1]);
        });

        it('only counts the selected products', () => {
            const { first, second, third, createItem, getRemaining } = setup({
                selection: { products: ['First', 'Second'] },
            });
            const items = [createItem(first, 1), createItem(third, 5)];

            expect(getRemaining(second, items)).toEqual([1]);
            expect(getRemaining(third, items)).toEqual([]);
        });

        it('counts the products of a selected category', () => {
            const { webshop, first, second, third, createItem, getRemaining } = setup({
                selection: { category: true },
            });
            expect(getRemaining(second, [createItem(first, 2)])).toEqual([0]);
            expect(getRemaining(third, [createItem(first, 2)])).toEqual([]);

            // A product that is added to the category later
            webshop.categories[0].productIds.push(third.id);
            expect(getRemaining(third, [createItem(first, 2)])).toEqual([0]);
        });

        it('applies every group a product is in', () => {
            const { webshop, first, second, createItem, getRemaining } = setup();
            webshop.meta.orderLimits.push(
                OrderLimit.create({
                    maximum: 1,
                    selection: OrderLimitSelection.create({ productIds: [first.id] }),
                }),
            );
            expect(getRemaining(first)).toEqual([2, 1]);
            expect(getRemaining(second, [createItem(first, 1)])).toEqual([1]);

            const cart = Cart.create({ items: [createItem(first, 2)] });
            expect(() => cart.validate(webshop)).toThrow('Product unavailable');
        });

        it('only counts earlier orders of the same group', () => {
            const all = setup({ ordered: 1 });
            expect(all.getRemaining(all.first)).toEqual([1]);

            const other = setup({ ordered: 1, selection: { products: ['First'] } });
            expect(other.getRemaining(other.first)).toEqual([2]);

            const category = setup({ ordered: 1, selection: { category: true } });
            expect(category.getRemaining(category.first)).toEqual([1]);
        });

        it('does not apply to administrators', () => {
            const { webshop, first } = setup({ ordered: 2 });
            const data = { cart: Cart.create({}), product: first, webshop, admin: true };
            expect(CartStockHelper.getOrderLimits(data)).toEqual([]);
        });

        it('does not name hidden products', () => {
            const { webshop, second } = setup({ selection: { products: ['First', 'Second'] } });
            const limit = webshop.meta.orderLimits[0];
            expect(limit.getNames(webshop)).toEqual(['First', 'Second']);
            second.hidden = true;
            expect(limit.getNames(webshop)).toEqual(['First']);
            expect(limit.getNames(webshop, { includeHidden: true })).toEqual(['First', 'Second']);
        });

        it('does not name a category with only hidden products', () => {
            const { webshop, first, second } = setup({ selection: { category: true } });
            const limit = webshop.meta.orderLimits[0];
            first.hidden = true;
            expect(limit.getNames(webshop)).toEqual(['Category']);
            second.hidden = true;
            expect(limit.getNames(webshop)).toEqual([]);
            expect(limit.getNames(webshop, { includeHidden: true })).toEqual(['Category']);
        });

        it('rejects a cart with different products above the maximum', () => {
            const { webshop, first, second, createItem } = setup();
            const cart = Cart.create({ items: [createItem(first, 2), createItem(second, 1)] });
            expect(() => cart.validate(webshop)).toThrow('Product unavailable');

            const adminCart = Cart.create({ items: [createItem(first, 2), createItem(second, 1)] });
            expect(() => adminCart.validate(webshop, true)).not.toThrow();
        });

        it('keeps the items in the cart when earlier orders already reached the maximum', () => {
            const { webshop, first, createItem } = setup({ ordered: 2 });
            const cart = Cart.create({ items: [createItem(first, 2)] });
            expect(() => cart.validate(webshop)).toThrow('Product unavailable');
            expect(cart.items).toHaveLength(1);
            expect(cart.items[0].cartError).not.toBeNull();

            // The payment of the earlier order failed
            webshop.orderedAmounts = [];
            cart.validate(webshop);
            expect(cart.items[0].cartError).toBeNull();
        });

        it('accepts a cart with exactly the maximum', () => {
            const { webshop, first, second, createItem } = setup();
            const cart = Cart.create({ items: [createItem(first, 1), createItem(second, 1)] });
            expect(() => cart.validate(webshop)).not.toThrow();
        });
    });

    describe('products that can not be combined', () => {
        function setup() {
            const first = Product.create({ name: 'First' });
            const second = Product.create({
                name: 'Second',
                incompatibleProductIds: [first.id, 'deleted-product'],
            });
            const third = Product.create({ name: 'Third' });
            const webshop = Webshop.create({ products: [first, second, third] });
            const createItem = (product: Product) =>
                CartItem.create({ product, productPrice: product.prices[0], amount: 1 });
            return { webshop, first, second, third, createItem };
        }

        it('applies in both directions', () => {
            const { webshop, first, second, third } = setup();
            expect(webshop.getIncompatibleProducts(first)).toEqual([second]);
            expect(webshop.getIncompatibleProducts(second)).toEqual([first]);
            expect(webshop.getIncompatibleProducts(third)).toEqual([]);
        });

        it('rejects only the item that was added last', () => {
            for (const reverse of [false, true]) {
                const { webshop, first, second, third, createItem } = setup();
                const [kept, dropped] = reverse ? [second, first] : [first, second];
                const cart = Cart.create({
                    items: [createItem(kept), createItem(dropped), createItem(third)],
                });
                expect(() => cart.validate(webshop)).toThrow('Product unavailable');
                expect(cart.items.map((i) => i.product.id)).toEqual([kept.id, third.id]);
            }
        });

        it('allows replacing an item by a product it can not be combined with', () => {
            const { webshop, first, second, createItem } = setup();
            const oldItem = createItem(first);
            const data = {
                cart: Cart.create({ items: [oldItem] }),
                product: second,
                webshop,
                admin: false,
            };
            expect(CartStockHelper.getIncompatibility(data)?.remaining).toBe(0);
            expect(CartStockHelper.getIncompatibility({ ...data, oldItem })).toBeNull();
        });

        it('does not apply to administrators', () => {
            const { webshop, first, second, createItem } = setup();
            const cart = Cart.create({ items: [createItem(first), createItem(second)] });
            expect(() => cart.validate(webshop, true)).not.toThrow();
        });
    });
});
