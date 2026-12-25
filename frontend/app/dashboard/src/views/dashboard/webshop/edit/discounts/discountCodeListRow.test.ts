import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import { ListRowFields } from '@stamhoofd/components/tables/classes/ListRow.ts';
import { PrivateDiscountCode } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { discountCodeListRow } from './discountCodeListRow';

test.each([
    { visible: ['usageCount', 'maximumUsage'], maximumUsage: 25, note: /5.*25/, rest: [] },
    { visible: ['usageCount', 'maximumUsage'], maximumUsage: null, note: /5/, rest: [] },
    { visible: ['usageCount'], maximumUsage: 25, note: /^(?!.*25).*5/, rest: [] },
    { visible: ['maximumUsage'], maximumUsage: 25, note: /^$/, rest: ['25'] },
])('shows $visible with maximum $maximumUsage without a field that is off', ({ visible, maximumUsage, note, rest }) => {
    const code = PrivateDiscountCode.create({ code: 'LEIDING', usageCount: 5, maximumUsage });
    const columns = [
        new Column<PrivateDiscountCode, number>({ id: 'usageCount', name: 'Gebruikt', getValue: code => code.usageCount }),
        new Column<PrivateDiscountCode, number | null>({ id: 'maximumUsage', name: 'Maximum', getValue: code => code.maximumUsage }),
    ];
    const fields = new ListRowFields(code, columns.filter(column => visible.includes(column.id)));
    expect(discountCodeListRow.getContent(code, fields).note).toMatch(note);
    expect(fields.rest().map(fact => fact.value).filter(Boolean)).toEqual(rest);
});
