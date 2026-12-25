import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import { ListRowFields } from '@stamhoofd/components/tables/classes/ListRow.ts';
import { PaymentProvider } from '@stamhoofd/structures';
import { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import { getSettlementStatusName, SettlementStatus } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import { expect, test } from 'vitest';
import { settlementListRow } from './settlementListRow';

const status = new Column<Settlement, SettlementStatus>({ id: 'status', name: 'Status', getValue: settlement => settlement.status, format: getSettlementStatusName });
const difference = new Column<Settlement, number>({ id: 'unexplainedAmount', name: 'Verschil', enabled: false, getValue: settlement => settlement.unexplainedAmount });

function getContent(data: Partial<Settlement>, ...columns: Column<Settlement, any>[]) {
    const settlement = Settlement.create({ provider: PaymentProvider.Mollie, reference: '1234567.2612.01', amount: 100_0000, status: SettlementStatus.Paid, settledAt: new Date(), ...data });
    const { facts, pills } = settlementListRow.getContent(settlement, new ListRowFields(settlement, columns));
    return { facts: facts?.map(fact => typeof fact === 'string' ? fact : fact.value).filter(Boolean), pills };
}

test('only mentions a status other than paid out', () => {
    expect(getContent({ status: SettlementStatus.Paid }, status)).toEqual({ facts: [], pills: [] });
    expect(getContent({ status: SettlementStatus.Failed }, status)).toEqual({ facts: [getSettlementStatusName(SettlementStatus.Failed)], pills: [] });
    expect(getContent({ status: SettlementStatus.Failed })).toEqual({ facts: [], pills: [] });
});

test('only mentions a difference when there is one, also by default', () => {
    expect(getContent({ unexplainedAmount: 0 }, difference).pills).toEqual([]);
    expect(getContent({ unexplainedAmount: 5_0000 }, difference).pills).toHaveLength(1);
    expect(getContent({ unexplainedAmount: 5_0000 }).pills).toEqual([]);
    expect(settlementListRow.isDefaultField(difference)).toBe(true);
});
