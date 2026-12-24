import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { getPaymentsObjectFetcher } from '@stamhoofd/components/fetchers/usePaymentsObjectFetcher.ts';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import { useTableSelection, VisibleRow } from '@stamhoofd/components/tables/useTableSelection';
import type { Payment } from '@stamhoofd/structures';
import { LimitedFilteredRequest, PaymentGeneral, PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, onTestFinished, test, vi } from 'vitest';
import { createApp, reactive, ref, shallowRef } from 'vue';
import { PaymentActionBuilder } from './PaymentActionBuilder';
import { useMarkPaymentsPaid } from './hooks/useMarkPaymentsPaid';

function usePaymentTable(refund = false) {
    const previous = PaymentGeneral.create({ id: 'previous', method: PaymentMethod.Transfer });
    const match = PaymentGeneral.create({ id: 'match', method: PaymentMethod.Transfer });
    const fetch = vi.fn(async (_query: LimitedFilteredRequest): Promise<{ results: PaymentGeneral[]; next?: LimitedFilteredRequest }> => ({ results: [match] }));
    const request = vi.fn(async (_options: { body: PatchableArrayAutoEncoder<Payment> }) => ({ data: [] }));
    const context = shallowRef({ authenticatedServer: { request } } as unknown as SessionContext);
    const present = vi.fn<(options: { components: { properties: { promise: () => Promise<{ properties: { payments: PaymentGeneral[] } }> } }[] }) => Promise<void>>();
    const table = reactive<object>(new TableObjectFetcher<PaymentGeneral>({
        objectFetcher: getPaymentsObjectFetcher(context, { fetch, fetchCount: async () => 1 }),
    })) as TableObjectFetcher<PaymentGeneral>;
    table.totalFilteredCount = 120;
    table.objects = [previous];
    const reload = vi.fn();
    const markPaid = vi.fn<ReturnType<typeof useMarkPaymentsPaid>>();
    // Continues after the warning that 'previous' is left out
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    const builder = new PaymentActionBuilder({
        markPaid, present, context, reload,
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
        confirm.mockRestore();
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
    return { markPaid, actions, selection, match, previous, fetch, select, table, request, present, reload, confirm };
}

test.each([true, false])('only changes matching payments after searching a partial page (paid: %s)', async (paid) => {
    const { markPaid, actions, selection, match, previous, fetch, confirm } = usePaymentTable();
    const action = actions.find(item => item.name === (paid ? $t('%1JQ') : $t('%MZ')))!;
    await action.handle(selection.buildSelectionObject());
    expect(markPaid).toHaveBeenCalledExactlyOnceWith([match], paid);
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0][0].confirmText).toBe($t('Doorgaan met 1 rij'));
    expect(fetch.mock.calls.map(([{ search, filter }]) => ({ search, filter }))).toEqual([
        { search: 'Peeters', filter: { id: { $in: [previous.id] } } },
        { search: 'Peeters', filter: { id: { $in: [match.id] } } },
    ]);
    expect([...selection.buildSelectionObject().markedRows.keys()]).toEqual([previous.id, match.id]);
});

test('does not change payments when the selection no longer matches or cannot be checked', async () => {
    const { markPaid, actions, selection, fetch } = usePaymentTable();
    const action = actions.find(item => item.name === $t('%1JQ'))!;
    fetch.mockResolvedValue({ results: [] });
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
    fetch.mockResolvedValue({ results: [fresh, fresh, extra] });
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
    expect(confirm.mock.calls[0][0].description).toBe($t('%aGQ', { amount: Formatter.price(1250) }));
    await mark([first, unchanged, payment('second', 2500, !paid)], paid);
    expect(confirm.mock.calls[1][0].description).toBe($t('%aF9', { count: 2, amount: Formatter.price(3750) }));
    expect(request).not.toHaveBeenCalled();
});

test('keeps ten explicit payments selected after opening the menu and widening the search', () => {
    const { selection, select, previous, match, table } = usePaymentTable();
    table.objects = [previous, match, ...Array.from({ length: 9 }, () => PaymentGeneral.create({ method: PaymentMethod.Transfer }))];
    table.totalFilteredCount = 11;
    for (const payment of table.objects.slice(2, 10)) {
        select(payment);
    }
    table.baseFilter = { status: { $eq: PaymentStatus.Created } };
    const filtered = selection.buildSelectionObject();
    expect(JSON.stringify(filtered.filter.filter)).toContain(JSON.stringify(table.baseFilter));
    expect(filtered.filter.search).toBe('Peeters');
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

test.each([1, 2])('omits invoiced and zero payments when cancelling %s eligible payments', async (count) => {
    const { selection, actions, match, previous, fetch, select, request, reload, confirm } = usePaymentTable();
    const invoice = PaymentGeneral.create({ method: PaymentMethod.Transfer, price: 2500, invoiceId: 'invoice' });
    select(invoice);
    match.price = 10_0000;
    const eligible = [match];
    if (count === 2) {
        const second = PaymentGeneral.create({ method: PaymentMethod.Transfer, price: 15_0000 });
        select(second);
        eligible.push(second);
    }
    fetch.mockResolvedValue({ results: [invoice, previous, ...eligible] });
    await actions.find(item => item.name === $t('%1Lh'))!.handle(selection.buildSelectionObject());
    expect(confirm.mock.calls[0][0].title).toBe(count === 1 ? $t('%1KD') : $t('%1NX', { count }));
    expect.soft(confirm.mock.calls[0][0].description).toContain(Formatter.price(count === 1 ? 10_0000 : 25_0000));
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0].body.getPatches().map(patch => patch.id)).toEqual(eligible.map(payment => payment.id));
    expect(reload).toHaveBeenCalledOnce();
});

test('opens refund only for selected payments in the search', async () => {
    const { selection, actions, present, match } = usePaymentTable(true);
    match.method = PaymentMethod.Bancontact;
    await actions.find(item => item.name === $t('%ZlG'))!.handle(selection.buildSelectionObject());
    expect(present).toHaveBeenCalledOnce();
    const view = await present.mock.calls[0][0].components[0].properties.promise();
    expect(view.properties.payments).toEqual([match]);
});

test.each([PaymentMethod.Transfer, PaymentMethod.Bancontact])('rejects a selection with only ineligible payments (%s) before confirmation', async (method) => {
    const request = vi.fn();
    const app = createApp({});
    app.provide('$context', { authenticatedServer: { request } });
    const mark = app.runWithContext(() => useMarkPaymentsPaid());
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
    const error = vi.spyOn(Toast, 'error');
    const show = vi.spyOn(Toast.prototype, 'show').mockImplementation(function (this: Toast) {
        return this;
    });
    onTestFinished(() => {
        confirm.mockRestore();
        error.mockRestore();
        show.mockRestore();
    });
    const online = method === PaymentMethod.Bancontact;
    const payment = PaymentGeneral.create({ method, price: online ? 12_5000 : 0, status: PaymentStatus.Created });
    expect(await mark([payment])).toBe(false);
    expect(error).toHaveBeenCalledExactlyOnceWith(online ? $t('%MX') : $t('%aGS'));
    expect(show).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
});

test.each([true, false])('submits exactly the non-zero manual payments in a mixed selection (paid: %s)', async (paid) => {
    const request = vi.fn(async (_options: { body: PatchableArrayAutoEncoder<Payment> }) => ({ data: [] }));
    const app = createApp({});
    app.provide('$context', { authenticatedServer: { request } });
    const mark = app.runWithContext(() => useMarkPaymentsPaid());
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
    onTestFinished(() => {
        confirm.mockRestore();
    });
    const status = paid ? PaymentStatus.Created : PaymentStatus.Succeeded;
    const payment = PaymentGeneral.create({ method: PaymentMethod.Transfer, price: 12_5000, status });
    const online = PaymentGeneral.create({ method: PaymentMethod.Bancontact, price: 9_0000, status });
    const zero = PaymentGeneral.create({ method: PaymentMethod.Transfer, price: 0, status });
    await mark([payment, online, zero], paid);
    expect(confirm.mock.calls[0][0].description).toBe($t('%aGQ', { amount: Formatter.price(12_5000) }));
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0].body.getPatches()).toMatchObject([{ id: payment.id, status: paid ? PaymentStatus.Succeeded : PaymentStatus.Created }]);
});

test('keeps exclusions for a partial search when only excluded payments are loaded', async () => {
    const { actions, selection, table, fetch, match, markPaid } = usePaymentTable();
    const excluded = Array.from({ length: 102 }, () => PaymentGeneral.create({ method: PaymentMethod.Transfer }));
    table.objects = excluded;
    table.totalFilteredCount = excluded.length;
    selection.isAllSelected.value = true;
    for (const [index, payment] of excluded.entries()) {
        const row = new VisibleRow<PaymentGeneral>();
        row.value = payment;
        row.currentIndex = index;
        selection.toggleRow(row, false);
    }
    expect(selection.hasSelection.value).toBe(false);
    table.searchQuery = 'Kamp';
    table.objects = excluded.slice(0, 20);
    expect.soft(selection.hasSelection.value).toBe(true);
    expect.soft(selection.getExpectedSelectionLength()).toBe(82);
    const data = selection.buildSelectionObject();
    expect(data.markedRowsAreSelected).toBe(false);
    expect(data.markedRows.size).toBe(102);
    fetch.mockResolvedValueOnce({ results: [excluded[0], excluded[101], match] });
    await actions.find(item => item.name === $t('%1JQ'))!.handle(data);
    expect(markPaid).toHaveBeenCalledExactlyOnceWith([match], true);
    expect(fetch.mock.calls[0][0].search).toBe('Kamp');
});

test('does not select all partial search results with as many matches as explicit marks', () => {
    const { selection, table, match, previous, select } = usePaymentTable();
    const extra = Array.from({ length: 100 }, () => PaymentGeneral.create({ method: PaymentMethod.Transfer }));
    table.objects = [previous, match, ...extra];
    table.totalFilteredCount = 102;
    for (const payment of extra) {
        select(payment);
    }
    expect(selection.isAllSelected.value).toBe(true);
    table.searchQuery = 'Kamp';
    table.objects = Array.from({ length: 20 }, () => PaymentGeneral.create({ method: PaymentMethod.Transfer }));
    expect(selection.isAllSelected.value).toBe(false);
    selection.isAllSelected.value = true;
    expect(selection.isAllSelected.value).toBe(true);
});

test('keeps an empty explicit intersection from becoming an export of all payments on the final page', () => {
    const { selection, table } = usePaymentTable();
    table.objects = [PaymentGeneral.create({ method: PaymentMethod.Transfer })];
    table.totalFilteredCount = 2;
    expect(selection.buildSelectionObject().markedRowsAreSelected).toBe(true);
    table.objects.push(PaymentGeneral.create({ method: PaymentMethod.Transfer }));
    expect(selection.hasSelection.value).toBe(false);
    const data = selection.buildSelectionObject();
    expect(data.markedRowsAreSelected).toBe(true);
    expect(data.filter.filter).toEqual({ id: { $in: [] } });
    expect(data.cachedAllValues).toBeUndefined();
});

test('sends large payment list and count filters in the body when reopening a breakdown', async () => {
    const request = vi.fn().mockResolvedValue({ data: { count: 1, results: [] } });
    const fetcher = getPaymentsObjectFetcher(shallowRef({ authenticatedServer: { request } } as unknown as SessionContext));
    const ids = Array.from({ length: 1001 }, () => crypto.randomUUID());
    const filter = { $or: [{ id: { $in: ids.slice(0, 1000) } }, { id: { $in: ids.slice(1000) } }] };
    const query = new LimitedFilteredRequest({ filter, search: 'Peeters', limit: 50 });
    await fetcher.fetch(query);
    await fetcher.fetchCount(query);
    expect(request).toHaveBeenCalledTimes(2);
    for (const [index, path] of ['/payments', '/payments/count'].entries()) {
        const options = request.mock.calls[index][0];
        expect.soft(options.method).toBe('POST');
        expect(options.path).toBe(path);
        expect.soft(options.body === query).toBe(true);
        expect.soft(options.query === undefined).toBe(true);
    }
});

test.each([true, false])('splits large payment filters without inverting the selection (explicit: %s)', (explicit) => {
    const { selection, table } = usePaymentTable();
    selection.isAllSelected.value = !explicit;
    table.objects = Array.from({ length: 1002 }, () => PaymentGeneral.create({ method: PaymentMethod.Transfer }));
    table.totalFilteredCount = table.objects.length;
    const marked = table.objects.slice(0, 1001);
    for (const [index, payment] of marked.entries()) {
        const row = new VisibleRow<PaymentGeneral>();
        row.value = payment;
        row.currentIndex = index;
        selection.toggleRow(row, explicit);
    }
    const data = selection.buildSelectionObject();
    expect(data.markedRowsAreSelected).toBe(explicit);
    const ids = marked.map(payment => payment.id);
    const filter = { $or: [{ id: { $in: ids.slice(0, 1000) } }, { id: { $in: ids.slice(1000) } }] };
    expect(data.filter.filter).toEqual(explicit ? filter : { $not: filter });
});

test('keeps an inverse selection actionable when the only exclusion is outside the search', async () => {
    const { actions, selection, previous, match, fetch, table, markPaid } = usePaymentTable();
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PaymentGeneral>();
    excluded.value = previous;
    excluded.currentIndex = 0;
    selection.toggleRow(excluded, false);
    table.objects = [match];
    table.totalFilteredCount = 1;
    expect.soft(selection.hasSelection.value).toBe(true);
    const data = selection.buildSelectionObject();
    expect.soft(data.markedRowsAreSelected).toBe(false);
    expect.soft(data.markedRows.has(previous.id)).toBe(true);
    fetch.mockResolvedValueOnce({ results: [match, previous] });
    await actions.find(item => item.name === $t('%1JQ'))!.handle(data);
    expect(markPaid).toHaveBeenCalledExactlyOnceWith([match], true);
    table.searchQuery = '';
    table.objects = [previous, match];
    table.totalFilteredCount = 2;
    expect(selection.getSelectionValue(excluded)).toBe(false);
});

test('sends all 500 excluded payment IDs to the server for an inverse selection', async () => {
    const { actions, selection, table, fetch, match, markPaid } = usePaymentTable();
    table.totalFilteredCount = 600;
    selection.isAllSelected.value = true;
    const excluded = new VisibleRow<PaymentGeneral>();
    excluded.currentIndex = 0;
    const ids: string[] = [];
    for (let i = 0; i < 500; i++) {
        excluded.value = PaymentGeneral.create({ method: PaymentMethod.Transfer, id: crypto.randomUUID() });
        ids.push(excluded.value.id);
        selection.toggleRow(excluded, false);
    }
    fetch.mockResolvedValueOnce({ results: [excluded.value!, match] });
    await actions.find(item => item.name === $t('%1JQ'))!.handle(selection.buildSelectionObject());
    expect(fetch.mock.calls[0][0].filter).toEqual({ $not: { id: { $in: ids } } });
    expect(fetch.mock.calls[0][0].search).toBe('Peeters');
    expect(markPaid).toHaveBeenCalledExactlyOnceWith([match], true);
});

test.each([true, false])('reloads displayed rows only after a successful select-all change (changed: %s)', async (changed) => {
    const { actions, selection, reload, markPaid } = usePaymentTable();
    selection.isAllSelected.value = true;
    markPaid.mockResolvedValueOnce(changed);
    await actions.find(item => item.name === $t('%1JQ'))!.handle(selection.buildSelectionObject());
    expect(reload).toHaveBeenCalledTimes(changed ? 1 : 0);
});
