import { BalanceItem, BalanceItemType } from '../BalanceItem.js';
import { Cart } from '../webshops/Cart.js';
import { CartItem, CartItemOption } from '../webshops/CartItem.js';
import { OrderData } from '../webshops/Order.js';
import { Option, OptionMenu, Product, ProductPrice } from '../webshops/Product.js';
import { getOrderArticles } from './orderArticles.js';
import { TranslatedString } from '../TranslatedString.js';

describe('getOrderArticles', () => {
    it.each([
        { customPriceIncludesExtraCosts: false, total: 23_00_00, optionPrice: 3_00_00 },
        { customPriceIncludesExtraCosts: true, total: 20_00_00, optionPrice: 0 },
    ])(
        'an option costs $optionPrice when customPriceIncludesExtraCosts is $customPriceIncludesExtraCosts',
        ({ customPriceIncludesExtraCosts, total, optionPrice }) => {
            const option = Option.create({
                name: TranslatedString.create('Drink'),
                price: 3_00_00,
            });
            const optionMenu = OptionMenu.create({
                name: TranslatedString.create('Extras'),
                options: [option],
            });
            const product = Product.create({
                name: TranslatedString.create('Ticket'),
                optionMenus: [optionMenu],
                prices: [
                    ProductPrice.create({
                        price: 20_00_00,
                        allowCustomPrice: true,
                        customPriceIncludesExtraCosts,
                    }),
                ],
            });
            const item = CartItem.create({
                product,
                productPrice: product.prices[0],
                options: [CartItemOption.create({ optionMenu, option })],
            });
            const cart = Cart.create({ items: [item] });
            item.calculatePrices(cart);
            const balanceItem = BalanceItem.create({
                type: BalanceItemType.Order,
                orderId: 'order',
                amount: 1,
                unitPrice: total,
            });

            const articles = getOrderArticles(
                balanceItem,
                total,
                new Map([['order', OrderData.create({ cart })]]),
                false,
            );

            expect(articles?.map(({ name, price }) => ({ name, price }))).toEqual([
                { name: 'Ticket', price: 20_00_00 },
                { name: 'Extras: Drink', price: optionPrice },
            ]);
        },
    );
});
