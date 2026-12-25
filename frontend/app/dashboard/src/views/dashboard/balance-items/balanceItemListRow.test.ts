import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import { ListRowFields } from '@stamhoofd/components/tables/classes/ListRow.ts';
import { BalanceItem, BalanceItemStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, test } from 'vitest';
import { balanceItemListRow } from './balanceItemListRow';

const ids = ['payablePriceWithVAT', 'pricePaid', 'pricePending', 'priceOpen', 'status'];

function getContent(data: Partial<BalanceItem>, visible = ids) {
    const item = BalanceItem.create({ amount: 1, unitPrice: 60_0000, ...data });
    const columns = visible.map(id => new Column<BalanceItem, unknown>({ id, name: id, getValue: () => '' }));
    const { value = '', note = '', pills = [] } = balanceItemListRow.getContent(item, new ListRowFields(item, columns));
    return { value, note, pills: pills.filter(pill => !!pill).map(pill => pill.icon) };
}

const price = Formatter.price(60_0000);
const nextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

test('shows the price without a pill while nothing deviates', () => {
    expect(getContent({})).toEqual({ value: price, note: '', pills: [] });
    expect(getContent({ pricePaid: 60_0000 })).toMatchObject({ value: price, note: expect.stringContaining(price), pills: [] });
});

test('shows what is paid and pending below each other', () => {
    expect(getContent({ pricePaid: 10_0000, pricePending: 20_0000 }).note.split('\n')).toHaveLength(2);
    expect(getContent({ pricePaid: 10_0000, pricePending: 20_0000 }, ['payablePriceWithVAT', 'pricePending']).note.split('\n')).toHaveLength(1);
});

test('shows the open amount when the price is hidden', () => {
    expect(getContent({ pricePaid: 10_0000 }).pills).toEqual([]);
    expect(getContent({ pricePaid: 10_0000 }, ['pricePaid', 'priceOpen']).pills).toEqual(['warning']);
});

test('puts a price that is not due yet between parentheses, as quiet text unless a part is paid', () => {
    expect(getContent({ dueAt: nextYear })).toMatchObject({ value: '', note: `(${price})` });
    expect(getContent({ dueAt: nextYear, pricePaid: 10_0000 }).value).toBe(`(${price})`);
});

test('only warns about money to pay back when too much is paid, not for a discount', () => {
    expect(getContent({ pricePaid: 80_0000 }).pills).toEqual(['warning']);
    expect(getContent({ pricePaid: 80_0000 }, ['pricePaid']).pills).toEqual([]);
    expect(getContent({ unitPrice: -15_0000, pricePaid: 5_0000 }).pills).toEqual(['warning']);
    expect(getContent({ unitPrice: -15_0000 }).pills).toEqual([]);
    expect(getContent({ status: BalanceItemStatus.Canceled }).pills).toEqual(['canceled']);
    expect(getContent({ status: BalanceItemStatus.Canceled, pricePaid: 60_0000 }).pills).toEqual(['canceled', 'warning']);
});
