import { Cart, CartItem, Product, Webshop, WebshopAuthType, WebshopMetaData, WebshopOrderMode } from '@stamhoofd/structures';
import { OrderedAmount, OrderLimit, OrderLimitSelection } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { expect, test } from 'vitest';
import { getProductStockTag } from './productStockTag';

const debate = Product.create({ name: 'Debat' });
const concert = Product.create({ name: 'Concert' });
const tour = Product.create({ name: 'Rondleiding' });

function getTag(product: Product, { inCart = [], ordered = [], orderMode = WebshopOrderMode.Bulk, editExisting = false, admin = false }: { inCart?: Product[]; ordered?: Product[]; orderMode?: WebshopOrderMode; editExisting?: boolean; admin?: boolean }) {
    const webshop = Webshop.create({
        products: [debate, concert, tour],
        meta: WebshopMetaData.create({
            orderMode,
            authType: WebshopAuthType.Required,
            orderLimits: [OrderLimit.create({ maximum: 1, selection: OrderLimitSelection.create({ productIds: [debate.id, concert.id] }) })],
        }),
    });
    webshop.orderedAmounts = ordered.map(p => OrderedAmount.create({ productId: p.id, amount: 1 }));
    const cart = Cart.create({ items: inCart.map(p => CartItem.create({ product: p, productPrice: p.prices[0] })) });
    return getProductStockTag({ product, webshop, cart, admin, editExisting })?.text ?? null;
}

const reached = () => $t('%zD');

test('the other products of a group show that its maximum is reached', () => {
    expect(getTag(concert, {})).toBeNull();
    expect(getTag(concert, { inCart: [debate] })).toBe(reached());
    expect(getTag(tour, { inCart: [debate] })).toBeNull();
    expect(getTag(concert, { inCart: [debate], admin: true })).toBeNull();
});

test('earlier orders count', () => {
    expect(getTag(concert, { ordered: [debate] })).toBe(reached());
    expect(getTag(concert, { ordered: [debate], orderMode: WebshopOrderMode.Single })).toBe(reached());
    expect(getTag(concert, { ordered: [tour] })).toBeNull();
});

test('an item that gets replaced does not count', () => {
    expect(getTag(concert, { inCart: [debate], orderMode: WebshopOrderMode.Single })).toBeNull();
    expect(getTag(debate, { inCart: [debate], editExisting: true })).toBeNull();
    expect(getTag(concert, { inCart: [debate], editExisting: true })).toBe(reached());
});

test('a product that cannot be combined with the cart shows with which product', () => {
    const lunch = Product.create({ name: 'Lunch', incompatibleProductIds: [debate.id] });
    const webshop = Webshop.create({ products: [debate, lunch] });
    const cart = Cart.create({ items: [CartItem.create({ product: debate, productPrice: debate.prices[0] })] });

    expect(getProductStockTag({ product: lunch, webshop, cart, admin: false, editExisting: false })?.text).toBe('Niet te combineren met Debat');
    expect(getProductStockTag({ product: debate, webshop, cart, admin: false, editExisting: false })).toBeNull();
    expect(getProductStockTag({ product: lunch, webshop, cart, admin: true, editExisting: false })).toBeNull();
});
