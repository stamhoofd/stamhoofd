import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { getPaymentsObjectFetcher } from '@stamhoofd/components/fetchers/usePaymentsObjectFetcher.ts';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import { useTableSelection, VisibleRow } from '@stamhoofd/components/tables/useTableSelection';
import type { Payment } from '@stamhoofd/structures';
import { LimitedFilteredRequest, PaymentGeneral, PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, onTestFinished, test, vi } from 'vitest';
import { createApp, ref, shallowRef } from 'vue';
import { PaymentActionBuilder } from './PaymentActionBuilder';
import { useMarkPaymentsPaid } from './hooks/useMarkPaymentsPaid';

function usePaymentTable(refund = false) {
    const previous = PaymentGeneral.create({ id: 'previous', method: PaymentMethod.Transfer });
    const match = PaymentGeneral.create({ id: 'match', method: PaymentMethod.Transfer });
    const fetch = vi.fn(async (_query: LimitedFilteredRequest): Promise<{ results: PaymentGeneral[]; next?: LimitedFilteredRequest }> => ({ results: [match] }));
    const request = vi.fn(async (_options: { body: PatchableArrayAutoEncoder<Payment> }) => ({ data: [] }));
    const context = shallowRef({ authenticatedServer: { request } } as unknown as SessionContext);
    const present = vi.fn<(options: { components: { properties: { promise: () => Promise<{ properties: { payments: PaymentGeneral[] } }> } }[] }) => Promise<void>>();
    const table = new TableObjectFetcher<PaymentGeneral>({
        objectFetcher: getPaymentsObjectFetcher(context, { fetch, fetchCount: async () => 1 }),
    });
    table.totalFilteredCount = 120;
    table.objects = [previous];
    const markPaid = vi.fn<ReturnType<typeof useMarkPaymentsPaid>>();
    const builder = new PaymentActionBuilder({
        markPaid, present, context,
        methods: [refund ? PaymentMethod.Bancontact : PaymentMethod.Transfer],
        $feature: () => refund,
        organization: { privateMeta: { mollieOnboarding: {} } },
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
    return { markPaid, actions, selection, match, previous, fetch, select, table, request, present };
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

test('keeps ten explicit payments selected after opening the menu and widening the search', () => {
    const { selection, select, previous, match, table } = usePaymentTable();
    table.objects = [previous, match, ...Array.from({ length: 9 }, () => PaymentGeneral.create({ method: PaymentMethod.Transfer }))];
    table.totalFilteredCount = 11;
    for (const payment of table.objects.slice(2, 10)) {
        select(payment);
    }
    selection.buildSelectionObject();
    table.searchQuery = '';
    table.objects.push(PaymentGeneral.create({ method: PaymentMethod.Transfer }));
    table.totalFilteredCount = 12;
    const widened = selection.buildSelectionObject();
    expect(widened.markedRowsAreSelected).toBe(true);
    expect([...widened.markedRows.keys()]).toEqual(table.objects.slice(0, 10).map(p => p.id));
});

test('checks the active status on a fully loaded page when a payment might have changed', async () => {
    const { selection, table, fetch, actions } = usePaymentTable();
    table.baseFilter = { status: { $eq: PaymentStatus.Created } };
    table.totalFilteredCount = table.objects.length;
    table.searchQuery = '';
    await actions.find(item => item.name === $t('%1JQ'))!.handle(selection.buildSelectionObject());
    expect(JSON.stringify(fetch.mock.calls[0][0].filter)).toContain(JSON.stringify(table.baseFilter));
});

test('checks explicit IDs in bounded requests and stops before marking if the next batch fails', async () => {
    const { selection, table, fetch, actions, markPaid, match, select } = usePaymentTable();
    table.totalFilteredCount = 700;
    for (let i = 0; i < 498; i++) {
        select(PaymentGeneral.create({ id: crypto.randomUUID(), method: PaymentMethod.Transfer }));
    }
    fetch.mockResolvedValueOnce({ results: [match] }).mockRejectedValueOnce(new Error('Offline'));
    await expect(actions.find(item => item.name === $t('%1JQ'))!.handle(selection.buildSelectionObject())).rejects.toThrow('Offline');
    expect(markPaid).not.toHaveBeenCalled();
    for (const [query] of fetch.mock.calls) {
        expect(query.search).toBe('Peeters');
        expect(encodeURIComponent(JSON.stringify(query.filter)).length).toBeLessThan(4000);
    }
});

test('retains the exclusion and the search for all pages of a select-all action', async () => {
    const { selection, fetch, actions, markPaid, previous, match } = usePaymentTable();
    selection.isAllSelected.value = true;
    const row = new VisibleRow<PaymentGeneral>();
    row.value = previous;
    row.currentIndex = 0;
    selection.toggleRow(row, false);
    const second = PaymentGeneral.create({ method: PaymentMethod.Transfer });
    const data = selection.buildSelectionObject();
    fetch.mockResolvedValueOnce({ results: [match], next: new LimitedFilteredRequest({ limit: 1, search: 'Peeters', pageFilter: { id: second.id } }) });
    fetch.mockResolvedValueOnce({ results: [second] });
    await actions.find(item => item.name === $t('%1JQ'))!.handle(data);
    expect(markPaid).toHaveBeenCalledExactlyOnceWith([match, second], true);
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [query] of fetch.mock.calls) {
        expect(query.search).toBe('Peeters');
        expect(JSON.stringify(query.filter)).toContain(previous.id);
        expect(JSON.stringify(query.filter)).toContain('$not');
    }
});

test('omits invoiced and zero payments when cancelling a selection', async () => {
    const { selection, actions, match, previous, fetch, select, request } = usePaymentTable();
    const invoice = PaymentGeneral.create({ method: PaymentMethod.Transfer, price: 2500, invoiceId: 'invoice' });
    select(invoice);
    match.price = 1000;
    fetch.mockResolvedValueOnce({ results: [invoice, previous, match] });
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    onTestFinished(() => {
        confirm.mockRestore();
    });
    await actions.find(item => item.name === $t('%1Lh'))!.handle(selection.buildSelectionObject());
    expect(confirm.mock.calls[0][0].title).toBe($t('%1KD'));
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0].body.getPatches().map(patch => patch.id)).toEqual([match.id]);
});

test('opens refund only for selected payments in the search', async () => {
    const { selection, actions, present, match } = usePaymentTable(true);
    match.method = PaymentMethod.Bancontact;
    await actions.find(item => item.name === $t('%ZlG'))!.handle(selection.buildSelectionObject());
    expect(present).toHaveBeenCalledOnce();
    const view = await present.mock.calls[0][0].components[0].properties.promise();
    expect(view.properties.payments).toEqual([match]);
});

test('submits exactly the non-zero manual payments in the confirmation', async () => {
    const request = vi.fn(async (_options: { body: PatchableArrayAutoEncoder<Payment> }) => ({ data: [] }));
    const app = createApp({});
    app.provide('$context', { authenticatedServer: { request } });
    const mark = app.runWithContext(() => useMarkPaymentsPaid());
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    onTestFinished(() => {
        confirm.mockRestore();
    });
    const payment = PaymentGeneral.create({ method: PaymentMethod.Transfer, price: 1250 });
    const zero = PaymentGeneral.create({ method: PaymentMethod.Transfer, price: 0 });
    await mark([payment, zero]);
    expect(confirm.mock.calls[0][0].description).toBe($t('Je wijzigt 1 betaling van {amount}.', { amount: Formatter.price(1250) }));
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0].body.getPatches().map(patch => patch.id)).toEqual([payment.id]);
});
