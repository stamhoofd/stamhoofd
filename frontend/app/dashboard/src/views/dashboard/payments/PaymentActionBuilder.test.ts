import { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import { useTableSelection, VisibleRow } from '@stamhoofd/components/tables/useTableSelection';
import type { LimitedFilteredRequest } from '@stamhoofd/structures';
import { PaymentGeneral, PaymentMethod } from '@stamhoofd/structures';
import { expect, onTestFinished, test, vi } from 'vitest';
import { createApp, ref } from 'vue';
import { PaymentActionBuilder } from './PaymentActionBuilder';

function usePaymentTable() {
    const previous = PaymentGeneral.create({ id: 'previous', method: PaymentMethod.Transfer });
    const match = PaymentGeneral.create({ id: 'match', method: PaymentMethod.Transfer });
    const fetch = vi.fn(async (_query: LimitedFilteredRequest) => ({ results: [match] }));
    const table = new TableObjectFetcher<PaymentGeneral>({
        objectFetcher: { fetch, fetchCount: async () => 1 },
    });
    table.totalFilteredCount = 120;
    table.objects = [previous];
    const markPaid = vi.fn();
    const builder = new PaymentActionBuilder({
        markPaid, methods: [PaymentMethod.Transfer], $feature: () => false,
    } as unknown as ConstructorParameters<typeof PaymentActionBuilder>[0]);
    const actions = builder.getActions();
    let selection!: ReturnType<typeof useTableSelection<PaymentGeneral>>;
    const app = createApp({
        setup() {
            selection = useTableSelection({ tableObjectFetcher: table, actions }, ref(false), ref(true), vi.fn());
            return () => null;
        },
    });
    app.provide('reactive_navigation_present', vi.fn());
    app.mount(document.createElement('div'));
    onTestFinished(() => {
        app.unmount();
        table.destroy();
    });
    const select = (payment: PaymentGeneral) => {
        const row = new VisibleRow<PaymentGeneral>();
        row.value = payment;
        row.currentIndex = 0;
        selection.toggleRow(row, true);
    };
    select(previous);
    table.searchQuery = 'Peeters';
    table.objects = [match];
    select(match);
    return { markPaid, actions, selection, match, previous, fetch };
}

test.each([true, false])('only changes matching payments after searching a partial page (paid: %s)', async (paid) => {
    const { markPaid, actions, selection, match, previous, fetch } = usePaymentTable();
    const action = actions.find(item => item.name === (paid ? $t('%1JQ') : $t('%MZ')))!;
    await action.handle(selection.buildSelectionObject());
    expect(markPaid).toHaveBeenCalledExactlyOnceWith([match], paid);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toMatchObject({
        search: 'Peeters', filter: { id: { $in: [previous.id, match.id] } },
    });
    expect([...selection.buildSelectionObject().markedRows.keys()]).toEqual([previous.id, match.id]);
});
