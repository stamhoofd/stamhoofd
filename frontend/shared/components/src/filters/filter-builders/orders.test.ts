import type { CheckoutMethod } from '@stamhoofd/structures';
import { Address, BalanceItemWithPrivatePayments, Cart, CartItem, CartItemPrice, compileToInMemoryFilter, OrderData, OrderStatus, PrivateOrder, privateOrderFilterCompilers, PrivateWebshop, Product, ProductPrice, RecordCategory, RecordSettings, RecordType, TranslatedString, WebshopDeliveryMethod, WebshopMetaData, WebshopOnSiteMethod, WebshopPreview, WebshopTakeoutMethod, WebshopTimeSlot, WebshopTimeSlots } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { describe, expect, test } from 'vitest';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import type { MultipleChoiceFilterBuilder, MultipleChoiceUIFilter } from '../MultipleChoiceUIFilter';
import type { NumberFilterBuilder } from '../NumberUIFilter';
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

    test('several chosen payment statuses are still one filter when they are read again', () => {
        const root = getWebshopOrderUIFilterBuilders(WebshopPreview.create({}))[0] as GroupUIFilterBuilder;
        const builder = root.builders.find(b => b.name === $t('%M6')) as MultipleChoiceFilterBuilder;
        const filter = builder.create();
        filter.selectedOptions = builder.multipleChoiceOptions.slice(0, 2);
        const stored = root.create();
        stored.filters = [filter];

        const read = root.fromStoredFilter(stored.build()).filters as MultipleChoiceUIFilter[];
        expect(read.map(child => child.builder)).toEqual([builder]);
        expect(read[0].selectedOptions).toEqual(filter.selectedOptions);
    });

    test('an old link to the filter for money to pay back becomes the current filter', () => {
        const builders = getWebshopOrderUIFilterBuilders(WebshopPreview.create({}));
        const builder = builders.find(b => b.name === $t('%M6')) as MultipleChoiceFilterBuilder;

        expect(builder.fromFilter({ amountToPay: { $lt: 0 } })?.build()).toEqual({ openBalance: { $lt: 0 } });
    });

    describe('the filter on time slots', () => {
        const createSlot = (day: number, start: number, end: number) => WebshopTimeSlot.create({ date: new Date(Date.UTC(2027, 0, day, 12)), startTime: start * 60, endTime: end * 60 });
        const address = Address.createDefault(Country.Belgium);
        const createTakeout = (timeSlots: WebshopTimeSlot[]) => WebshopTakeoutMethod.create({ name: 'Afhalen', address, timeSlots: WebshopTimeSlots.create({ timeSlots }) });
        const createOnSite = (timeSlots: WebshopTimeSlot[]) => WebshopOnSiteMethod.create({ name: 'Ter plaatse', address, timeSlots: WebshopTimeSlots.create({ timeSlots }) });
        const createDelivery = (timeSlots: WebshopTimeSlot[]) => WebshopDeliveryMethod.create({ name: 'Levering', timeSlots: WebshopTimeSlots.create({ timeSlots }) });
        const getBuilders = (...checkoutMethods: CheckoutMethod[]) => getWebshopOrderUIFilterBuilders(WebshopPreview.create({ meta: WebshopMetaData.create({ checkoutMethods }) }));
        const slots = [createSlot(9, 19, 20), createSlot(9, 17, 18), createSlot(10, 17, 18), createSlot(9, 18, 19)];

        test('lists each time once, from early to late', () => {
            const builder = getBuilders(createTakeout(slots)).find(b => b.name === $t('%Uo')) as MultipleChoiceFilterBuilder;

            expect(builder.multipleChoiceOptions.map(option => option.name)).toEqual(['17:00 - 18:00', '18:00 - 19:00', '19:00 - 20:00']);
        });

        test('is named after the checkout methods, and is left out when there is only one time', () => {
            const names = [$t('%Uo'), $t('%Up'), $t('%1GD')];
            const getNames = (...methods: CheckoutMethod[]) => getBuilders(...methods).map(b => b.name).filter(name => names.includes(name));

            expect(getNames(createTakeout(slots))).toEqual([$t('%Uo')]);
            expect(getNames(createDelivery(slots))).toEqual([$t('%Up')]);
            expect(getNames(createOnSite(slots))).toEqual([$t('%1GD')]);
            expect(getNames(createTakeout(slots), createDelivery(slots))).toEqual([$t('%1GD')]);
            expect(getNames(createTakeout([createSlot(9, 17, 18), createSlot(10, 17, 18)]))).toEqual([]);
        });

        test.each([
            { chosen: ['17001800'], isInverted: false, matches: [false, true, true, false, false] },
            { chosen: ['19002000', '17001800'], isInverted: false, matches: [true, true, true, false, false] },
            { chosen: ['19002000', '17001800'], isInverted: true, matches: [false, false, false, true, true] },
        ])('finds the orders of $chosen (inverted: $isInverted) and is still the same filter when it is read again', ({ chosen, isInverted, matches }) => {
            const builders = getBuilders(createTakeout(slots));
            const root = builders[0] as GroupUIFilterBuilder;
            const builder = builders.find(b => b.name === $t('%Uo')) as MultipleChoiceFilterBuilder;
            const filter = builder.create({ isInverted });
            filter.selectedOptions = chosen.map(value => builder.multipleChoiceOptions.find(option => option.value === value)!);

            const orders = [...slots, null].map(timeSlot => PrivateOrder.create({ webshopId: 'webshop', data: OrderData.create({ timeSlot }) }));
            expect(orders.map(compileToInMemoryFilter(filter.build(), privateOrderFilterCompilers))).toEqual(matches);

            const numberBuilder = builders.find(b => b.name === $t('%xA')) as NumberFilterBuilder;
            const numberFilter = numberBuilder.create();
            const stored = root.create();
            stored.filters = [filter, numberFilter];
            const [read, ...others] = root.fromStoredFilter(stored.build()).filters as MultipleChoiceUIFilter[];
            expect(others.map(other => other.builder)).toEqual([numberBuilder]);
            expect(read.builder).toBe(builder);
            expect(read.isInverted).toBe(isInverted);
            expect(read.selectedOptions.map(option => option.value)).toEqual([...chosen].sort());

            stored.filters = [filter];
            expect(root.fromStoredFilter(stored.build()).filters.map(child => child.builder)).toEqual([builder]);

            // The webshop no longer has 17:00 - 18:00
            const changed = getBuilders(createTakeout([...slots.filter(slot => slot.startTime !== 17 * 60), createSlot(9, 16, 18)]))[0] as GroupUIFilterBuilder;
            const readLater = changed.fromStoredFilter(stored.build()).build();
            const earlier = PrivateOrder.create({ webshopId: 'webshop', data: OrderData.create({ timeSlot: createSlot(9, 16, 18) }) });
            expect([...orders, earlier].map(compileToInMemoryFilter(readLater, privateOrderFilterCompilers))).toEqual([...matches, isInverted]);
        });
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
