import type { StamhoofdFilter } from '@stamhoofd/structures';
import { Option, OptionMenu, Product, ProductPrice, Webshop, WebshopField } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { GroupUIFilter } from '../GroupUIFilter';
import type { UIFilter } from '../UIFilter';
import { UnknownUIFilter } from '../UnknownUIFilter';
import { getCartFilterBuilder } from './checkout';

function containsUnknownFilter(filter: UIFilter): boolean {
    if (filter instanceof UnknownUIFilter) {
        return true;
    }
    return filter instanceof GroupUIFilter && filter.filters.some(f => containsUnknownFilter(f));
}

describe('getCartFilterBuilder', () => {
    const small = ProductPrice.create({ name: 'Klein' });
    const large = ProductPrice.create({ name: 'Groot' });
    const chocolate = Option.create({ name: 'Chocolade' });
    const topping = OptionMenu.create({ name: 'Topping', options: [chocolate, Option.create({ name: 'Suiker' })] });
    const remark = WebshopField.create({ name: 'Opmerking' });
    const product = Product.create({ name: 'Wafels', prices: [small, large], optionMenus: [topping], customFields: [remark] });
    const webshop = Webshop.create({ products: [product] });
    const builder = getCartFilterBuilder(webshop);
    const productGroupBuilder = builder.builders.find(b => b.name === 'Wafels');
    const amountBuilder = builder.builders[0];

    const priceFilter = { productPrice: { id: { $in: [small.id] } } };
    const toppingFilter = { options: { $elemMatch: { optionMenu: { id: topping.id }, option: { id: { $in: [chocolate.id] } } } } };

    test.each<[string, StamhoofdFilter]>([
        ['one condition', priceFilter],
        ['two conditions', { $and: [priceFilter, toppingFilter] }],
        ['a free input field that equals a value', { fieldAnswers: { $and: [{ field: { id: remark.id } }, { answer: { $eq: 'Zonder suiker' } }] } }],
        ['a free input field that contains a value', { fieldAnswers: { $and: [{ field: { id: remark.id } }, { answer: { $contains: 'suiker' } }] } }],
    ])('reads a product filter with %s back as the product group', (_, conditions) => {
        const filter = { items: { $elemMatch: { $and: [{ product: { id: product.id } }, conditions] } } };

        const uiFilter = builder.fromFilter(filter) as GroupUIFilter;

        expect(containsUnknownFilter(uiFilter)).toBe(false);
        expect(uiFilter.filters).toHaveLength(1);
        expect(uiFilter.filters[0].builder).toBe(productGroupBuilder);
        expect(uiFilter.build()).toEqual(filter);
    });

    test('reads a product filter next to another cart filter back as both filters', () => {
        const productFilter = { $and: [{ product: { id: product.id } }, priceFilter] };
        const filter = { items: { $elemMatch: { $and: [productFilter, { amount: { $gte: 2 } }] } } };

        const uiFilter = builder.fromFilter(filter) as GroupUIFilter;

        expect(containsUnknownFilter(uiFilter)).toBe(false);
        expect(uiFilter.filters).toHaveLength(2);
        expect(uiFilter.filters[0].builder).toBe(productGroupBuilder);
        expect(uiFilter.filters[1].builder).toBe(amountBuilder);
        expect(uiFilter.build()).toEqual(filter);
    });
});
