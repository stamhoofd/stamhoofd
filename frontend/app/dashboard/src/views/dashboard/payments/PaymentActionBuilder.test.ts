import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import { useTableSelection, VisibleRow } from '@stamhoofd/components/tables/useTableSelection';
import type { LimitedFilteredRequest } from '@stamhoofd/structures';
import { PaymentGeneral, PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, onTestFinished, test, vi } from 'vitest';
import { createApp, ref } from 'vue';
import { PaymentActionBuilder } from './PaymentActionBuilder';
import { useMarkPaymentsPaid } from './hooks/useMarkPaymentsPaid';

function usePaymentTable() {
    const previous = PaymentGeneral.create({ id: 'previous', method: PaymentMethod.Transfer });
    const match = PaymentGeneral.create({ id: 'match', method: PaymentMethod.Transfer });
    const fetch = vi.fn(async (_query: LimitedFilteredRequest) => ({ results: [match] }));
    const table = new TableObjectFetcher<PaymentGeneral>({
        objectFetcher: { fetch, fetchCount: async () => 1 },
    });
    table.totalFilteredCount = 120;
    table.objects = [previous];
    const markPaid = vi.fn<ReturnType<typeof useMarkPaymentsPaid>>();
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

test('does not change payments when the selection no longer matches or cannot be checked', async () => {
    const { markPaid, actions, selection, fetch } = usePaymentTable();
    const action = actions.find(item => item.name === $t('%1JQ'))!;
    fetch.mockResolvedValueOnce({ results: [] });
    await expect(action.handle(selection.buildSelectionObject())).rejects.toMatchObject({ code: 'empty_selection' });
    fetch.mockRejectedValueOnce(new Error('Offline'));
    await expect(action.handle(selection.buildSelectionObject())).rejects.toThrow('Offline');
    expect(markPaid).not.toHaveBeenCalled();
});

test('keeps the original selected row and ignores duplicate or unmarked payments', async () => {
    const { markPaid, actions, selection, match, fetch } = usePaymentTable();
    const action = actions.find(item => item.name === $t('%1JQ'))!;
    const fresh = PaymentGeneral.create({ id: match.id, method: PaymentMethod.Transfer, price: 2500 });
    const extra = PaymentGeneral.create({ id: 'other', method: PaymentMethod.Transfer });
    fetch.mockResolvedValueOnce({ results: [fresh, fresh, extra] });
    await action.handle(selection.buildSelectionObject());
    expect(markPaid).toHaveBeenCalledExactlyOnceWith([match], true);
    expect(markPaid.mock.calls[0][0][0]).toBe(match);
    expect(match.price).toBe(2500);
});

test.each([true, false])('confirms only the count and total that will actually change (paid: %s)', async (paid) => {
    const request = vi.fn();
    const app = createApp({});
    app.provide('$context', { authenticatedServer: { request } });
    const mark = app.runWithContext(() => useMarkPaymentsPaid());
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
    onTestFinished(() => {
        confirm.mockRestore();
    });
    const payment = (id: string, price: number, succeeded: boolean) => PaymentGeneral.create({
        id, price, method: PaymentMethod.Transfer, status: succeeded ? PaymentStatus.Succeeded : PaymentStatus.Created,
    });
    const unchanged = payment('unchanged', 8000, paid);
    const first = payment('first', 1250, !paid);
    await mark([first, unchanged], paid);
    expect(confirm.mock.calls[0][0].description).toBe($t('Je wijzigt 1 betaling van {amount}.', { amount: Formatter.price(1250) }));
    await mark([first, unchanged, payment('second', 2500, !paid)], paid);
    expect(confirm.mock.calls[1][0].description).toBe($t('Je wijzigt {count} betalingen voor in totaal {amount}.', { count: 2, amount: Formatter.price(3750) }));
    expect(request).not.toHaveBeenCalled();
});
