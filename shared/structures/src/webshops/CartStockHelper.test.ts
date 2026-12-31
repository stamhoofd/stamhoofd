import { Cart } from './Cart.js';
import { CartItem, CartItemOption } from './CartItem.js';
import { CartStockHelper } from './CartStockHelper.js';
import { Option, OptionMenu, Product, ProductPrice } from './Product.js';
import { Webshop } from './Webshop.js';
import { TranslatedString } from '../TranslatedString.js';

describe('Structure.CartStockHelper', () => {
    /**
     * Cart items with a negative amount are rejected by CartItem.validate, but the stock calculations must not
     * count them either: otherwise they would free up stock for the other items in the cart.
     */
    describe('ignores items with a negative amount in the cart', () => {
        function setup() {
            const option = Option.create({ name: TranslatedString.create('Option'), stock: 2 });
            const optionMenu = OptionMenu.create({
                name: TranslatedString.create('Menu'),
                options: [option],
            });
            const productPrice = ProductPrice.create({
                name: TranslatedString.create('Price'),
                price: 5_0000,
                stock: 2,
            });
            const product = Product.create({
                name: TranslatedString.create('Product'),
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
});
