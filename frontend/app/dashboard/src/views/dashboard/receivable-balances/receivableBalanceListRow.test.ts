import { ColorHelper } from '@stamhoofd/components/ColorHelper.ts';
import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import { ListRowFields } from '@stamhoofd/components/tables/classes/ListRow.ts';
import { ReceivableBalance, ReceivableBalanceObject, ReceivableBalancePicture, ReceivableBalanceType } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { receivableBalanceListRow } from './receivableBalanceListRow';

function create(data: Partial<ReceivableBalance>) {
    const picture = ReceivableBalancePicture.create({ initials: 'LV', color: '#a3195b' });
    return ReceivableBalance.create({ objectType: ReceivableBalanceType.member, object: ReceivableBalanceObject.create({ name: 'Lotte', picture }), organizationId: '', ...data });
}

function getContent(data: Partial<ReceivableBalance>) {
    const balance = create(data);
    const columns = ['amountOpen', 'amountPending', 'type'].map(id => new Column<ReceivableBalance, string>({ id, name: id, getValue: () => id }));
    const { value, note, facts, pills = [] } = receivableBalanceListRow.getContent(balance, new ListRowFields(balance, columns));
    return { hasValue: !!value, hasNote: !!note, facts: facts?.filter(Boolean), pills: pills.filter(pill => !!pill).length };
}

test.each([
    { amountOpen: 10_0000, amountPending: 0, hasValue: true, hasNote: false, pills: 0 },
    { amountOpen: 10_0000, amountPending: 5_0000, hasValue: true, hasNote: true, pills: 0 },
    { amountOpen: 0, amountPending: 5_0000, hasValue: false, hasNote: true, pills: 0 },
    { amountOpen: 0, amountPending: 0, hasValue: true, hasNote: false, pills: 0 },
    { amountOpen: -10_0000, amountPending: 0, hasValue: false, hasNote: false, pills: 1 },
])('shows € $amountOpen open and € $amountPending pending', ({ amountOpen, amountPending, ...expected }) => {
    expect(getContent({ amountOpen, amountPending })).toMatchObject(expected);
});

test('only names the type of a row that is not a member', () => {
    expect(getContent({}).facts).toEqual([]);
    expect(getContent({ objectType: ReceivableBalanceType.organization }).facts).toEqual(['type']);
});

test('shows a person as a circle in their own color and an organization as a square in its color', () => {
    const member = create({});
    expect(receivableBalanceListRow.thumbnail!.get(member)).toMatchObject({ initials: 'LV', color: ColorHelper.getColorForId(member.object.id), radius: 'circle' });
    const organization = receivableBalanceListRow.thumbnail!.get(create({ objectType: ReceivableBalanceType.organization }));
    expect(organization).toMatchObject({ initials: 'LV', color: '#a3195b' });
    expect(organization.radius).toBeUndefined();
});
