import { CartReservedSeat } from '../SeatingPlan.js';
import { assignSeatsToItems } from './assignSeatsToItems.js';
import { Cart } from './Cart.js';
import { CartItem } from './CartItem.js';
import { Product, ProductPrice } from './Product.js';

describe('assignSeatsToItems', () => {
    const regular = ProductPrice.create({ price: 15_00_00 });
    const included = ProductPrice.create({
        price: 20_00_00,
        allowCustomPrice: true,
        customPriceIncludesExtraCosts: true,
    });
    const product = Product.create({ seatingPlanId: 'seating-plan', prices: [regular, included] });
    const vip = CartReservedSeat.create({ section: 's', row: 'A', seat: '1', price: 5_00_00 });
    const normal = CartReservedSeat.create({ section: 's', row: 'A', seat: '2', price: 0 });

    function createItems(prices: ProductPrice[]) {
        return prices.map((productPrice) => CartItem.create({ product, productPrice }));
    }

    it.each([
        { name: 'expensive seat first', seats: [vip, normal] },
        { name: 'expensive seat last', seats: [normal, vip] },
    ])('has the same total for every selection order ($name)', ({ seats }) => {
        const items = createItems([included, regular]);
        const cart = Cart.create({ items });

        assignSeatsToItems(items, seats);
        for (const item of items) {
            item.calculatePrices(cart);
        }

        expect(items.map((item) => item.getPriceWithoutDiscounts())).toEqual([20_00_00, 20_00_00]);
        expect(items[1].seats).toEqual([vip]);
    });

    it('gives the most expensive seat to the item that pays the most for it', () => {
        const uitpas = ProductPrice.create({
            price: 3_00_00,
            uitpasBaseProductPriceId: regular.id,
            uitpasReducesExtraCosts: true,
        });
        const items = createItems([uitpas, regular]);

        assignSeatsToItems(items, [vip, normal]);

        expect(items.map((item) => item.seats)).toEqual([[normal], [vip]]);
    });

    it('keeps the selected order when all items pay the extra costs', () => {
        const items = createItems([regular, regular]);

        assignSeatsToItems(items, [normal, vip]);

        expect(items.map((item) => item.seats)).toEqual([[normal], [vip]]);
    });
});
