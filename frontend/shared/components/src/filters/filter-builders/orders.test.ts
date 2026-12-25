import { BalanceItemWithPrivatePayments, Cart, CartItem, CartItemPrice, compileToInMemoryFilter, OrderData, OrderStatus, PrivateOrder, privateOrderFilterCompilers, PrivateWebshop, Product, ProductPrice, RecordCategory, RecordSettings, RecordType, TranslatedString, WebshopMetaData, WebshopPreview } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import type { MultipleChoiceFilterBuilder } from '../MultipleChoiceUIFilter';
import { getWebshopOrderUIFilterBuilders } from './orders';

describe('getWebshopOrderUIFilterBuilders', () => {
    test('the status filter shows the icon and color of each status', () => {
        const builders = getWebshopOrderUIFilterBuilders(WebshopPreview.create({}));
        const statusBuilder = builders.find(b => b.name === $t('%1A')) as MultipleChoiceFilterBuilder;

        expect(statusBuilder.multipleChoiceOptions.map(o => ({ value: o.value, icon: o.icon, color: o.color }))).toEqual([
            { value: OrderStatus.Created, icon: 'new', color: 'primary' },
            { value: OrderStatus.Prepared, icon: 'clock', color: 'secondary' },
            { value: OrderStatus.Collect, icon: 'box', color: 'tertiary' },
            { value: OrderStatus.Completed, icon: 'success', color: 'success' },
            { value: OrderStatus.Canceled, icon: 'canceled', color: 'error' },
        ]);
    });

    test.each([
        { status: OrderStatus.Created, pricePaid: 10_00, matches: false },
        { status: OrderStatus.Created, pricePaid: 12_00, matches: true },
        { status: OrderStatus.Canceled, pricePaid: 0, matches: false },
        { status: OrderStatus.Canceled, pricePaid: 10_00, matches: true },
    ])('the filter for money to pay back on a $status order of 10 euro with $pricePaid paid: $matches', ({ status, pricePaid, matches }) => {
        const builders = getWebshopOrderUIFilterBuilders(WebshopPreview.create({}));
        const builder = builders.find(b => b.name === $t('%M6')) as MultipleChoiceFilterBuilder;
        const option = builder.multipleChoiceOptions.find(o => o.name === $t('%10b'))!;
        const filter = builder.wrapFilter!([option.value]);

        const item = CartItem.create({ product: Product.create({}), productPrice: ProductPrice.create({}), calculatedPrices: [CartItemPrice.create({ price: 10_00 })] });
        const order = PrivateOrder.create({
            webshopId: 'webshop',
            status,
            data: OrderData.create({ cart: Cart.create({ items: [item] }) }),
            balanceItems: [BalanceItemWithPrivatePayments.create({ unitPrice: 10_00, pricePaid })],
        });

        expect(compileToInMemoryFilter(filter, privateOrderFilterCompilers)(order)).toBe(matches);
    });

    test('an old link to the filter for money to pay back becomes the current filter', () => {
        const builders = getWebshopOrderUIFilterBuilders(WebshopPreview.create({}));
        const builder = builders.find(b => b.name === $t('%M6')) as MultipleChoiceFilterBuilder;

        expect(builder.fromFilter({ amountToPay: { $lt: 0 } })?.build()).toEqual({ openBalance: { $lt: 0 } });
    });

    test('the questionnaires are groups just before the advanced filters, which come last', () => {
        const questionnaire = RecordCategory.create({
            name: TranslatedString.create('Allergieën'),
            records: [RecordSettings.create({ name: TranslatedString.create('Allergisch'), type: RecordType.Checkbox })],
        });
        const [root] = getWebshopOrderUIFilterBuilders(PrivateWebshop.create({ meta: WebshopMetaData.create({ recordCategories: [questionnaire] }) }));
        if (!(root instanceof GroupUIFilterBuilder)) {
            throw new Error('Expected a filter group');
        }

        expect(root.creatableBuilderGroups.slice(-2).map(group => group.title)).toEqual(['Allergieën', $t('%HQ')]);
    });
});
