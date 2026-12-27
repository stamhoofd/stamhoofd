import { CartItem, CartReservedSeat, Checkout, Discount, Product, ProductDiscount, ProductDiscountSettings, ProductPrice, ProductSelector, ProductsSelector, SeatingPlan, SeatingPlanCategory, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection, Webshop, WebshopMetaData, WebshopOrderMode } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { priceCartItem } from './priceCartItem';

const section = SeatingPlanSection.create({ rows: [SeatingPlanRow.create({ label: 'A', seats: [SeatingPlanSeat.create({ label: '1', category: 'comfort' })] })] });
const seatingPlan = SeatingPlan.create({ sections: [section], categories: [SeatingPlanCategory.create({ id: 'comfort', price: 8_00_00 })] });
const product = Product.create({ prices: [ProductPrice.create({ price: 14_00_00 })], seatingPlanId: seatingPlan.id });

function createWebshop({ defaultDiscounts = [] as Discount[] } = {}) {
    return Webshop.create({ products: [product], meta: WebshopMetaData.create({ orderMode: WebshopOrderMode.Cart, seatingPlans: [seatingPlan], defaultDiscounts }) });
}

function createItem() {
    return CartItem.create({ product, productPrice: product.prices[0] });
}

test('includes the extra costs of seats, without changing the edited item and the checkout', () => {
    const checkout = Checkout.create({});
    const cartItem = createItem();
    cartItem.seats = [CartReservedSeat.create({ section: section.id, row: 'A', seat: '1' })];

    const priced = priceCartItem({ cartItem, oldItem: null, checkout, webshop: createWebshop() });
    expect(priced.item.getPriceWithDiscounts()).toBe(22_00_00);
    expect(priced.checkout.totalPrice).toBe(22_00_00);
    expect(cartItem.seats[0].price).toBe(0);
    expect(checkout.cart.items).toHaveLength(0);
});

test('an edited item replaces the old one and keeps its discount', () => {
    // Only the first of two equally expensive items gets the discount
    const discount = Discount.create({
        productDiscounts: [ProductDiscountSettings.create({
            product: ProductsSelector.create({ products: [ProductSelector.create({ productId: product.id })] }),
            discounts: [ProductDiscount.create({ discountPerPiece: 2_00_00 })],
        })],
    });
    const checkout = Checkout.create({});
    checkout.cart.items = [createItem(), createItem()];
    const oldItem = checkout.cart.items[0];

    const priced = priceCartItem({ cartItem: oldItem.clone(), oldItem, checkout, webshop: createWebshop({ defaultDiscounts: [discount] }) });
    expect(priced.item.getPriceWithDiscounts()).toBe(12_00_00);
    expect(priced.checkout.totalPrice).toBe(26_00_00);
});
