import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { EncodeMedium, PatchableArray } from '@stamhoofd/common-encoding';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage';
import { Column } from '@stamhoofd/components/tables/classes/Column';
import { InMemoryTableAction } from '@stamhoofd/components/tables/classes/TableAction';
import { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import { useTableSelection, VisibleRow } from '@stamhoofd/components/tables/useTableSelection';
import { getOrderListFields } from '@stamhoofd/components/webshops/getOrderListFields';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import type { SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { Address, BalanceItem, BalanceItemPaymentDetailed, BalanceItemPaymentWithPrivatePayment, BalanceItemRelation, BalanceItemRelationType, BalanceItemWithPrivatePayments, CountFilteredRequest, LimitedFilteredRequest, mergeFilters, OrderData, OrderStatus, PaymentGeneral, PaymentMethod, PaymentStatus, PaymentType, Platform, PrivateOrder, PrivateOrderWithTickets, PrivatePayment, SortItemDirection, TicketPrivate, Version, WebshopOnSiteMethod, WebshopPreview, WebshopTakeoutMethod, WebshopTimeSlot } from '@stamhoofd/structures';
import { StringCompare } from '@stamhoofd/utility';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createApp, reactive, ref } from 'vue';
import { IndexBoxDecoder } from './IndexBox';
import { getTicketOrder } from './tickets/getTicketOrder';
import { WebshopManager } from './WebshopManager';
import { pause } from './webshopOrderTestHelpers';
import { createPrivateOrderIndexBox, splitIndexFilter } from './ordersIndexedDBSorters';
import { OrderActionBuilder } from './orders/OrderActionBuilder';
import { OrderRequiredFilterHelper } from './orders/OrderRequiredFilterHelper';
import { useOrdersObjectFetcher } from './orders/useOrdersObjectFetcher';
import { WebshopSettingsKeys } from './repositories/WebshopSettingsStore';
import { WebshopTicketPatchesStore, WebshopTicketsStore } from './repositories/WebshopTicketsRepo';
import { OrdersStore, StalePaymentError } from './repositories/WebshopOrdersRepo';
import { waitForRows } from './webshopTableTestHelpers';

const { ASC, DESC } = SortItemDirection;

describe('Local webshop order sorting', () => {
    const excluded = { $not: { status: OrderStatus.Completed } };

    it('can evaluate a negated status on the stored index values', () => {
        expect(splitIndexFilter(excluded, null)).toEqual({ indexFilter: excluded, coversFilter: true });
    });

    it('combines tickets and indexed alternatives but leaves unsupported predicates on the order', () => {
        const scanned = { ticketScanStatus: { $in: ['all'] } };
        const hasTickets = { ticketCount: { $gt: 0 } };
        const tickets = { $or: [scanned, { $not: hasTickets }] };
        expect(splitIndexFilter(tickets, null, true).ticketFilter).toEqual({ $and: [tickets] });
        expect(splitIndexFilter(tickets, null).ticketFilter).toBeUndefined();
        const mixed = { $or: [scanned, excluded] };
        expect(splitIndexFilter(mixed, null, true).ticketFilter).toEqual({ $and: [mixed] });
        expect(splitIndexFilter({ $or: [scanned, { unknown: 1 }] }, null, true).ticketFilter).toBeUndefined();
    });

    it.each(['checkoutMethod', 'timeSlotTime'])('keeps other %s filters on decoded orders', (key) => {
        const group = { [key]: { $eq: null } };
        const fallback = { indexFilter: null, coversFilter: false };
        expect(splitIndexFilter(group, null)).toEqual(fallback);
        expect(splitIndexFilter({ [key]: { $neq: null } }, null, true)).toEqual(fallback);
        expect(splitIndexFilter({ $or: [group, excluded] }, null, true)).toEqual(fallback);
    });

    it.each(['checkoutMethod', 'timeSlotTime'])('counts %s groups on indexes and decodes only visible rows across pages', async (key) => {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const manager = new WebshopManager({} as SessionContext, preview);
        vi.spyOn(manager, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(manager, 'syncAll').mockResolvedValue();
        const decode = vi.spyOn(IndexBoxDecoder.prototype, 'decode');
        try {
            const orders = ['a', 'b', 'c', 'd'].map((id, i) => PrivateOrder.create({ id, number: i + 1, webshopId: preview.id }));
            for (const [i, order] of orders.entries()) {
                order.data.customer.firstName = i === 1 ? 'Jan' : 'Eva';
                if (i !== 1) {
                    order.data.customer.phone = '+32 478 12 34 56';
                }
                if (i < 3) {
                    const address = Address.create({});
                    order.data.checkoutMethod = i === 2 ? WebshopOnSiteMethod.create({ address }) : WebshopTakeoutMethod.create({ address });
                    order.data.timeSlot = WebshopTimeSlot.create({ date: new Date(), startTime: i === 2 ? 540 : 480 });
                }
            }
            await new OrdersStore({ database: manager.database }).putAll(orders);
            const value = key === 'checkoutMethod' ? orders[0].data.checkoutMethod!.type : orders[0].data.timeSlot!.timeIndex;
            const group = { [key]: { $eq: value } };
            const missing = { [key]: { $eq: null } };
            const required = OrderRequiredFilterHelper.getDefault(preview.id);
            let enabled = true;
            const fetcher = useOrdersObjectFetcher(manager, {}, flag => enabled && flag === 'table-list-view');
            const count = (filter: StamhoofdFilter, search?: string) => fetcher.fetchCount(new CountFilteredRequest({ filter: mergeFilters([required, filter]), search }));

            expect(await count(group)).toBe(2);
            expect(await count(missing)).toBe(1);
            expect(await count({ $not: missing })).toBe(3);
            expect(await count({ [key]: { $eq: '' } })).toBe(0);
            expect(await count(group, 'Eva')).toBe(1);
            expect(await count(group, '1')).toBe(1);
            expect(await count(missing, '1')).toBe(0);
            expect(await count(group, '0478 12 34 56')).toBe(1);
            expect(await count(missing, '0478 12 34 56')).toBe(1);
            expect(await count({ $and: [group, { number: { $eq: 1 } }] })).toBe(1);
            expect(await count({ $and: [missing, { phone: { $eq: '+32 478 12 34 56' } }] })).toBe(1);
            expect(await count(group, '3')).toBe(0);
            expect(await count({ $not: group })).toBe(2);
            expect(decode).toHaveBeenCalledTimes(0);

            const refresh = vi.spyOn(manager.tickets, 'refreshOrders');
            expect(await count({ $and: [group, { ticketScanStatus: { $in: ['all'] } }] })).toBe(0);
            expect(refresh.mock.calls[0][0].map(row => row.id).sort()).toEqual(['a', 'b']);
            expect(decode).not.toHaveBeenCalled();

            const sort = fetcher.extendSort!([{ key, order: ASC }, { key: 'number', order: ASC }]);
            const first = await fetcher.fetch(new LimitedFilteredRequest({ limit: 1, sort, filter: mergeFilters([required, { $not: group }]) }));
            const next = await fetcher.fetch(first.next!);
            expect([...first.results, ...next.results].map(order => order.id)).toEqual(['d', 'c']);
            expect((await fetcher.fetch(next.next!)).results).toEqual([]);
            expect(decode).toHaveBeenCalledTimes(2);

            enabled = false;
            decode.mockClear();
            expect(await count({ $not: group })).toBe(2);
            expect(decode).toHaveBeenCalledTimes(4);
        } finally {
            decode.mockRestore();
            await manager.database.delete();
        }
    });

    it.each(['status', 'paymentMethod', 'checkoutMethod', 'timeSlotTime'])('intersects exact lookups with %s groups before decoding', async (key) => {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const manager = new WebshopManager({} as SessionContext, preview);
        vi.spyOn(manager, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(manager, 'syncAll').mockResolvedValue();
        const decode = vi.spyOn(IndexBoxDecoder.prototype, 'decode');
        try {
            const order = PrivateOrder.create({ id: 'a', number: 12, status: OrderStatus.Created, webshopId: preview.id });
            order.data.customer.phone = '+32470123456';
            order.data.paymentMethod = PaymentMethod.Transfer;
            await new OrdersStore({ database: manager.database }).putAll([order]);
            const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
            onTestFinished(() => reads.mockRestore());
            const fetcher = useOrdersObjectFetcher(manager, {}, flag => flag === 'table-list-view');
            const value = key === 'status' ? order.status : key === 'paymentMethod' ? order.data.paymentMethod : null;
            const group = { [key]: { $eq: value } };
            const required = OrderRequiredFilterHelper.getDefault(preview.id);
            const sort = fetcher.extendSort!([{ key, order: ASC }, { key: 'number', order: ASC }]);
            const lookups: StamhoofdFilter[] = [{ number: { $eq: order.number } }, { phone: { $eq: order.data.customer.phone } }];
            for (const lookup of lookups) {
                const filter = mergeFilters([required, lookup, { $not: group }]);
                expect(await fetcher.fetchCount(new CountFilteredRequest({ filter }))).toBe(0);
                expect((await fetcher.fetch(new LimitedFilteredRequest({ limit: 1, sort, filter }))).results).toEqual([]);
                expect(await fetcher.fetchCount(new CountFilteredRequest({ filter: mergeFilters([required, lookup, group]) }))).toBe(1);
            }
            expect(decode).not.toHaveBeenCalled();
            expect(reads.mock.contexts.filter(store => (store as IDBObjectStore).name === OrdersStore.storeName)).toHaveLength(0);
        } finally {
            decode.mockRestore();
            await manager.database.delete();
        }
    });

    it.each(['+32470123456', '1'])('counts exact matches for %s with a status list without reading hidden orders', async (search) => {
        const { store, fetcher, order } = useGroupedSelection();
        const orders = [order('hidden', OrderStatus.Created, 1), order('visible', OrderStatus.Prepared, 2), order('excluded', OrderStatus.Completed, 3)];
        for (const match of orders) {
            match.data.customer.phone = '+32 470 12 34 56';
        }
        await store.putAll(orders);
        const table = new TableObjectFetcher({ objectFetcher: fetcher });
        const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
        onTestFinished(() => {
            reads.mockRestore();
            table.destroy();
        });
        const group = { status: { $eq: OrderStatus.Created } };
        table.sort = [{ key: 'status', order: ASC }, { key: 'number', order: ASC }];
        table.baseFilter = { status: { $in: [OrderStatus.Created, OrderStatus.Prepared] } };
        table.searchQuery = search;
        table.setCollapsedFilter({ $not: group });
        table.currentEndIndex = 2;
        await table.fetchIfNeeded();

        const visible = search === '1' ? [] : ['visible'];
        await expect.poll(() => table.totalFilteredCount).toBe(visible.length + 1);
        expect(table.objects.map(item => item.id)).toEqual(visible);
        expect(await table.fetchGroupCount(group, new AbortController().signal)).toBe(1);
        const ids = reads.mock.calls.flatMap(([id], i) => (reads.mock.contexts[i] as IDBObjectStore).name === OrdersStore.storeName ? [id] : []);
        expect(new Set(ids)).toEqual(new Set(visible));
    });

    it('reuses the cached status index for an exact search with a status list', async () => {
        const { store, order } = useGroupedSelection();
        await store.putAll([order('a', OrderStatus.Created, 1)]);
        const status = { $in: [OrderStatus.Created, OrderStatus.Prepared] };
        await store.getCandidateIds({ status }, { allowGroupFilters: true });
        const cursor = vi.spyOn(IDBIndex.prototype, 'openKeyCursor');
        const key = vi.spyOn(IDBIndex.prototype, 'getKey');
        const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
        onTestFinished(() => {
            cursor.mockRestore();
            key.mockRestore();
            reads.mockRestore();
        });
        const result = await store.getCandidateIds({ status, number: { $eq: 1 } }, { allowGroupFilters: true });
        expect([...result.ids]).toEqual(['a']);
        expect(cursor).not.toHaveBeenCalled();
        expect(key).not.toHaveBeenCalled();
        expect(reads).not.toHaveBeenCalledWith('a');
    });

    it('resumes between two missing number keys and keeps the id order', async () => {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const manager = new WebshopManager({} as SessionContext, preview);
        vi.spyOn(manager, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(manager, 'syncAll').mockResolvedValue();
        try {
            // The current writer requires a number. Seed records with absent index keys directly.
            const db = await manager.database.get();
            const transaction = db.transaction(OrdersStore.storeName, 'readwrite');
            for (const id of ['c', 'a', 'b']) {
                const order = PrivateOrder.create({ id, number: 1, status: OrderStatus.Created, webshopId: preview.id });
                const box = createPrivateOrderIndexBox(order).encode({ version: Version, medium: EncodeMedium.Database });
                if (id !== 'c') {
                    Object.assign(box.indexes!, { number: null });
                    Object.assign(box.value!, { number: null });
                }
                transaction.objectStore(OrdersStore.storeName).put(box);
            }
            await new Promise<void>((resolve, reject) => {
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
            });
            const fetcher = useOrdersObjectFetcher(manager, {}, flag => flag === 'table-list-view');
            const sort = fetcher.extendSort!([{ key: 'status', order: ASC }, { key: 'number', order: ASC }]);
            const page = await fetcher.fetch(new LimitedFilteredRequest({ limit: 2, sort }));
            expect(page.results.map(order => order.id)).toEqual(['c', 'a']);
            const next = await fetcher.fetch(page.next!);
            expect(next.results.map(order => order.id)).toEqual(['b']);
            expect(next.next).toBeUndefined();
        } finally {
            await manager.database.delete();
        }
    });

    it.each(['checkoutMethod', 'paymentMethod', 'timeSlotTime'])('groups by %s with equal row values across pages', async (key) => {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const manager = new WebshopManager({} as SessionContext, preview);
        vi.spyOn(manager, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(manager, 'syncAll').mockResolvedValue();
        const store = new OrdersStore({ database: manager.database });
        try {
            const first = PrivateOrder.create({ id: 'b', number: 2, webshopId: preview.id });
            const last = PrivateOrder.create({ id: 'a', number: 1, webshopId: preview.id });
            if (key === 'checkoutMethod') {
                first.data.checkoutMethod = WebshopTakeoutMethod.create({ address: Address.create({}) });
                last.data.checkoutMethod = WebshopOnSiteMethod.create({ address: Address.create({}) });
            } else if (key === 'paymentMethod') {
                first.data.paymentMethod = PaymentMethod.Transfer;
                last.data.paymentMethod = PaymentMethod.PointOfSale;
            } else {
                const date = new Date();
                first.data.timeSlot = WebshopTimeSlot.create({ date, startTime: 480 });
                last.data.timeSlot = WebshopTimeSlot.create({ date, startTime: 540 });
            }
            await store.putAll([last, first]);

            const fetcher = useOrdersObjectFetcher(manager, {}, flag => flag === 'table-list-view');
            for (const direction of [ASC, DESC]) {
                const sort = fetcher.extendSort!([{ key, order: direction }, { key: 'validAt', order: ASC }]);
                const page = await fetcher.fetch(new LimitedFilteredRequest({ limit: 1, sort }));
                const next = await fetcher.fetch(page.next!);
                expect([...page.results, ...next.results].map(order => order.id)).toEqual(direction === ASC ? ['b', 'a'] : ['a', 'b']);
            }
            if (key !== 'timeSlotTime') {
                // Method row sorts still use the stored enum keys, even within a status group.
                for (const prefix of [[], [{ key: 'status', order: ASC }]]) {
                    const sort = fetcher.extendSort!([...prefix, { key, order: ASC }]);
                    const page = await fetcher.fetch(new LimitedFilteredRequest({ limit: 3, sort }));
                    expect(page.results.map(order => order.id)).toEqual(['a', 'b']);
                }
            }
        } finally {
            await manager.database.delete();
        }
    });

    it('resumes after the stored cursor when another store inserts orders between pages', async () => {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const manager = new WebshopManager({} as SessionContext, preview);
        vi.spyOn(manager, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(manager, 'syncAll').mockResolvedValue();
        const store = new OrdersStore({ database: manager.database });
        const order = (id: string) => PrivateOrder.create({ id, webshopId: preview.id, status: OrderStatus.Created, number: 1 });
        try {
            await store.putAll([order('b'), order('c'), order('e'), order('f')]);
            const fetcher = useOrdersObjectFetcher(manager, {}, flag => flag === 'table-list-view');
            const sort = fetcher.extendSort!([{ key: 'status', order: ASC }, { key: 'number', order: ASC }]);
            const first = await fetcher.fetch(new LimitedFilteredRequest({ limit: 2, sort }));
            expect(first.results.map(item => item.id)).toEqual(['b', 'c']);

            await store.putAll([order('a'), order('d')]);
            const second = await fetcher.fetch(first.next!);
            expect(second.results.map(item => item.id)).toEqual(['d', 'e']);
            const last = await fetcher.fetch(second.next!);
            expect(last.results.map(item => item.id)).toEqual(['f']);
            expect(last.next).toBeUndefined();
        } finally {
            await manager.database.delete();
        }
    });

    it.each([
        { id: 'a', status: OrderStatus.Completed },
        { id: 'c', status: OrderStatus.Created },
        { id: 'd', status: OrderStatus.Canceled },
    ])('keeps the original grouped bulk selection when $id moves to $status between pages', async ({ id, status }) => {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const manager = new WebshopManager({} as SessionContext, preview);
        vi.spyOn(manager, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(manager, 'syncAll').mockResolvedValue();
        const store = new OrdersStore({ database: manager.database });
        const order = (id: string, status: OrderStatus, number: number) => PrivateOrder.create({ id, webshopId: preview.id, status, number });
        try {
            await store.putAll([
                order('a', OrderStatus.Created, 1),
                order('b', OrderStatus.Created, 2),
                order('c', OrderStatus.Prepared, 1),
                order('d', OrderStatus.Prepared, 2),
            ]);
            const fetcher = useOrdersObjectFetcher(manager, {}, flag => flag === 'table-list-view');
            const action = new InMemoryTableAction<PrivateOrderWithTickets>({ handler: vi.fn() });
            const pages: string[][] = [];
            const items = await action.fetchAll(new LimitedFilteredRequest({
                limit: 2,
                sort: fetcher.extendSort!([{ key: 'status', order: ASC }, { key: 'number', order: ASC }]),
                filter: { $not: { status: OrderStatus.Canceled } },
            }), fetcher, {
                async onResultsReceived(page) {
                    pages.push(page.map(item => item.id));
                    if (pages.length === 1) {
                        await store.putAll([order(id, status, 1)]);
                    }
                },
            });
            expect(pages[0]).toEqual(['a', 'b']);
            expect(items.map(item => item.id)).toEqual(['a', 'b', 'c', 'd']);
        } finally {
            await manager.database.delete();
        }
    });

    it('applies the current group direction and filter to explicitly selected orders only in list view', async () => {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const manager = new WebshopManager({} as SessionContext, preview);
        vi.spyOn(manager, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(manager, 'syncAll').mockResolvedValue();
        const store = new OrdersStore({ database: manager.database });
        try {
            const orders = [OrderStatus.Created, OrderStatus.Prepared, OrderStatus.Completed, OrderStatus.Created].map((status, i) =>
                PrivateOrderWithTickets.create({ id: String(i), webshopId: preview.id, status, number: i + 1 }),
            );
            orders[1].validAt = new Date();
            await store.putAll(orders);
            const markedRows = new Map(orders.slice(0, 3).map(item => [item.id, item]));
            const action = new InMemoryTableAction<PrivateOrderWithTickets>({ handler: vi.fn() });
            let enabled = true;
            const fetcher = useOrdersObjectFetcher(manager, {}, flag => enabled && flag === 'table-list-view');
            expect(fetcher.preserveExplicitSelection).toBe('local');
            const reversed = fetcher.extendSort!([{ key: 'status', order: DESC }, { key: 'number', order: ASC }]);
            async function selected(sort: SortList, filter: StamhoofdFilter) {
                const { items } = await action.getSelection({
                    filter: new LimitedFilteredRequest({ limit: 2, sort, filter }),
                    fetcher,
                    markedRows,
                    markedRowsAreSelected: true,
                }, {});
                return items.map(item => item.id);
            }
            const ids = { id: { $in: [...markedRows.keys()] } };
            expect(await selected(fetcher.extendSort!([{ key: 'status', order: DESC }]), ids)).toEqual(['0', '1', '2']);
            expect(await selected(reversed, ids)).toEqual(['2', '1', '0']);
            expect(await selected(reversed, { $and: [ids, excluded] })).toEqual(['1', '0']);
            expect(await selected(reversed, { $and: [ids, { validAt: null }] })).toEqual(['2', '0']);
            enabled = false;
            expect(fetcher.preserveExplicitSelection).toBeUndefined();
            expect(await selected(reversed, ids)).toEqual(['0', '1', '2']);
        } finally {
            await manager.database.delete();
        }
    });

    function useGroupedSelection() {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const manager = new WebshopManager({} as SessionContext, preview);
        onTestFinished(async () => {
            await manager.database.delete();
        });
        vi.spyOn(manager, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(manager, 'syncAll').mockResolvedValue();
        const store = new OrdersStore({ database: manager.database });
        const fetcher = useOrdersObjectFetcher(manager, {}, flag => flag === 'table-list-view');
        const sort = fetcher.extendSort!([{ key: 'status', order: ASC }, { key: 'number', order: ASC }]);
        const order = (id: string, status: OrderStatus, number: number) => PrivateOrderWithTickets.create({ id, webshopId: preview.id, status, number });
        return { manager, store, fetcher, sort, order };
    }

    /** The warnings that tell the user that nothing was changed. */
    function collectWarnings() {
        const warnings: string[] = [];
        const show = vi.spyOn(Toast.prototype, 'show').mockImplementation(function (this: Toast) {
            if (this.icon === 'warning yellow') {
                warnings.push(this.message);
            }
            return this;
        });
        onTestFinished(() => show.mockRestore());
        return warnings;
    }

    it.each(['status', 'payment'].flatMap(action => ['unchanged', 'unrelated', 'canceled', 'reloading'].map(change => ({ action, change }))))('rechecks explicit orders between bulk pages ($action, $change)', async ({ action, change }) => {
        const { manager, store, order, fetcher } = useGroupedSelection();
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const otherStore = new OrdersStore({ database: second.database });
        const table = reactive(new TableObjectFetcher({ objectFetcher: fetcher, maxLimit: 100 })) as unknown as TableObjectFetcher<PrivateOrderWithTickets>;
        onTestFinished(() => {
            second.closeDatabase();
            table.destroy();
        });
        const rows = Array.from({ length: 101 }, (_, index) => order(String(index + 1), OrderStatus.Created, index + 1));
        await store.putAll(rows);
        const status = new Column<PrivateOrderWithTickets, OrderStatus>({ name: 'status', getValue: item => item.status });
        const column = getOrderListFields([status]).find(field => field.id === 'status')!;
        table.setFilter({ status: { $eq: OrderStatus.Created } });
        table.setSort([{ key: 'number', order: ASC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 100);
        await waitForRows(table, () => table.objects.length, 101);
        await expect.poll(() => table.totalFilteredCount).toBe(101);
        const selection = createApp({}).runWithContext(() => useTableSelection(
            { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(), ref(true),
        ));
        for (const [index, item] of table.objects.entries()) {
            const row = new VisibleRow<PrivateOrderWithTickets>();
            row.currentIndex = index;
            row.value = item;
            selection.toggleRow(row, true);
        }
        if (change === 'reloading') {
            table.reset(true, true);
        }
        const selected = selection.buildMenuSelection().selection;
        expect(selected.markedRowsAreSelected).toBe(true);
        expect(selected.markedRows.size).toBe(101);
        expect(await selected.isPageCurrent?.()).toBe(change === 'reloading' ? undefined : true);
        const canceled = change === 'canceled' || change === 'reloading';
        const pages: string[][] = [];
        const fetch = fetcher.fetch.bind(fetcher);
        vi.spyOn(fetcher, 'fetch').mockImplementation(async (request, options) => {
            const page = await fetch(request, options);
            if (options?.bulk && !options.signal) {
                pages.push(page.results.map(item => item.id));
                if (pages.length === 1 && change !== 'unchanged') {
                    const number = canceled ? 1 : 102;
                    await otherStore.putAll([order(String(number), OrderStatus.Canceled, number)]);
                }
            }
            return page;
        });
        const { builder } = paymentActions(manager, Platform.create({}));
        const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
        const markPaid = vi.spyOn(builder, 'markPaid').mockResolvedValue();
        const index = Object.values(OrderStatus).filter(value => value !== OrderStatus.Deleted).indexOf(OrderStatus.Completed);
        const command = action === 'status' ? builder.getStatusActions()[index] : builder.getPaymentActions()[0];
        const warnings = collectWarnings();
        await command.handle(selected);
        expect(warnings).toHaveLength(canceled ? 1 : 0);
        expect(pages.map(page => page.length)).toEqual([100, 1]);
        expect(pages[0][0]).toBe('1');
        const acted = () => (action === 'status' ? markAs : markPaid).mock.calls.map(([items]) => items.map(item => item.id));
        const ids = rows.map(item => item.id);
        expect(acted()).toEqual(canceled ? [] : [ids]);

        if (canceled) {
            await expect.poll(() => table.totalFilteredCount).toBe(100);
            await waitForRows(table, () => table.objects.length, 100);
            await command.handle(selected);
            expect(acted()).toEqual([]);
            expect(warnings).toHaveLength(2);
            await expect.poll(() => table.totalFilteredCount).toBe(100);
            await waitForRows(table, () => table.objects.length, 100);
            const reopened = selection.buildMenuSelection().selection;
            expect([...reopened.markedRows.keys()]).toEqual(ids.slice(1));
            await command.handle(reopened);
            expect(acted()).toEqual([ids.slice(1)]);
        }
    });

    it.each(['grouped', 'columns', 'list'].flatMap(view => ['unchanged', 'irrelevant', 'expired', 'replaced', 'read error', 'irrelevant during check', 'empty before click', 'expired before click', 'replaced before click', 'read error before click', 'explicit', 'explicit irrelevant', 'explicit scan', 'explicit before click', 'row menu', 'row irrelevant', 'row before click'].map(change => ({ view, change }))))('checks ticket matches after the delete dialog and on retry ($view, $change)', async ({ view, change }) => {
        const { manager, store, order, fetcher } = useGroupedSelection();
        const second = new WebshopManager({
            user: { id: 'scanner' },
            auth: { canAccessWebshop: () => true, canAccessWebshopTickets: () => true },
        } as unknown as SessionContext, manager.preview);
        const table = reactive(new TableObjectFetcher({ objectFetcher: fetcher, maxLimit: 10 })) as unknown as TableObjectFetcher<PrivateOrderWithTickets>;
        const status = new Column<PrivateOrderWithTickets, OrderStatus>({ name: 'status', getValue: item => item.status });
        const column = getOrderListFields([status]).find(field => field.id === 'status')!;
        const selection = createApp({}).runWithContext(() => useTableSelection(
            { tableObjectFetcher: table, actions: [] }, ref(view !== 'columns'), ref(true), vi.fn(), ref(true),
        ));
        vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
        vi.spyOn(manager, 'backgroundReloadWebshop').mockImplementation(() => {});
        const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
        onTestFinished(() => {
            confirm.mockRestore();
            second.closeDatabase();
            table.destroy();
        });
        const rows = [1, 2, 3].map(number => order(String(number), number === 2 ? OrderStatus.Prepared : OrderStatus.Created, number));
        const tickets = rows.map(row => TicketPrivate.create({
            orderId: row.id, secret: 'ticket-' + row.id, index: 1, total: 1, scannedAt: row.id === '3' ? new Date('2026-01-02') : null,
        }));
        const [ticket, , replacement] = tickets;
        await store.putAll(rows);
        await new WebshopTicketsStore({ database: manager.database }).putAll(tickets);
        table.setFilter({ ticketScanStatus: { $in: ['none'] } });
        table.setSort([{ key: 'number', order: ASC }], view === 'grouped' ? { column, direction: ASC } : null);
        table.delayFetchUntil = null;
        table.setVisible(0, 9);
        await expect.poll(() => table.totalFilteredCount).toBe(2);
        await waitForRows(table, () => table.objects.map(item => item.id).sort(), ['1', '2']);
        selection.setShowSelection(true);
        const rowMenu = change.startsWith('row');
        const irrelevant = change.includes('irrelevant');
        const explicit = change.startsWith('explicit');
        if (explicit) {
            for (const [index, item] of table.objects.entries()) {
                const row = new VisibleRow<PrivateOrderWithTickets>();
                row.currentIndex = index;
                row.value = item;
                selection.toggleRow(row, true);
            }
        } else if (!rowMenu) {
            selection.isAllSelected.value = true;
        }
        const selected = rowMenu
            ? selection.buildSelectionObject([table.objects.find(item => item.id === '1')!], true)
            : selection.buildMenuSelection().selection;
        expect(selected.markedRowsAreSelected).toBe(explicit || rowMenu);
        const platform = Platform.create({});
        platform.config.featureFlags.push('table-list-view');
        const { builder } = paymentActions(manager, platform);
        const trash = builder.getActions().find(item => item.icon === 'trash')!;
        const writes = vi.spyOn(manager.orders, 'putPatches').mockResolvedValue([]);
        const warnings = collectWarnings();
        if (change.endsWith('before click')) {
            const reset = vi.spyOn(table, 'reset');
            const patches = tickets.slice(0, change === 'empty before click' ? 2 : 1).map(item => TicketPrivate.patch({ id: item.id, secret: item.secret, scannedAt: new Date() }));
            const replaced = change === 'replaced before click' || change === 'read error before click';
            if (replaced) {
                patches.push(TicketPrivate.patch({ id: replacement.id, secret: replacement.secret, scannedAt: null }));
            }
            await second.tickets.putPatches(patches);
            if (rowMenu) {
                const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
                const markPaid = vi.spyOn(builder, 'markPaid').mockResolvedValue();
                await builder.getStatusActions()[0].handle(selected);
                await builder.getPaymentActions()[0].handle(selected);
                expect(markAs).not.toHaveBeenCalled();
                expect(markPaid).not.toHaveBeenCalled();
                markAs.mockRestore();
                markPaid.mockRestore();
            }
            if (change === 'read error before click') {
                vi.spyOn(fetcher, 'fetch').mockRejectedValueOnce(new Error('Cannot read selection'));
                await expect(trash.handle(selected)).rejects.toThrow('Cannot read selection');
            }
            await trash.handle(selected);
            await trash.handle(selected);
            expect(confirm).not.toHaveBeenCalled();
            expect(writes).not.toHaveBeenCalled();
            await waitForRows(table, () => table.objects.map(item => item.id).sort(), change === 'empty before click' ? [] : replaced ? ['2', '3'] : ['2']);
            expect(reset).toHaveBeenCalledOnce();
            expect(warnings).toHaveLength(rowMenu ? 4 : 2);
            return;
        }

        const fetch = fetcher.fetch.bind(fetcher);
        const read = vi.spyOn(fetcher, 'fetch');
        if (change === 'explicit') {
            const count = vi.spyOn(fetcher, 'fetchCount');
            const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
            const markPaid = vi.spyOn(builder, 'markPaid').mockResolvedValue();
            await builder.getStatusActions()[0].handle(selected);
            await builder.getPaymentActions()[0].handle(selected);
            expect(markAs).toHaveBeenCalledOnce();
            expect(markPaid).toHaveBeenCalledOnce();
            // One normal fetchAll count per action, no second membership query.
            expect(count).toHaveBeenCalledTimes(2);
            markAs.mockRestore();
            markPaid.mockRestore();
        }
        const unchanged = change === 'unchanged' || change === 'explicit';
        confirm.mockImplementationOnce(async () => {
            read.mockClear();
            expect(writes).not.toHaveBeenCalled();
            if (irrelevant) {
                await second.tickets.putPatch(TicketPrivate.patch({ id: replacement.id, secret: replacement.secret, scannedAt: new Date('2026-02-02') }));
                if (change === 'irrelevant during check') {
                    read.mockImplementationOnce(async (...args) => {
                        const page = await fetch(...args);
                        await second.tickets.putPatch(TicketPrivate.patch({ id: replacement.id, secret: replacement.secret, scannedAt: new Date('2026-02-03') }));
                        return page;
                    });
                }
            } else if (!unchanged) {
                const patches = [TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() })];
                if (change === 'replaced' || change === 'read error') {
                    patches.push(TicketPrivate.patch({ id: replacement.id, secret: replacement.secret, scannedAt: null }));
                }
                await second.tickets.putPatches(patches);
                if (change === 'read error') {
                    read.mockRejectedValueOnce(new Error('Cannot read selection'));
                }
            }
            return true;
        });
        const changed = !unchanged && !irrelevant;
        const deleted = rowMenu ? ['1'] : ['1', '2'];
        const ids = () => writes.mock.calls.map(([patches]) => {
            expect(patches.getPatches().every(item => item.status === OrderStatus.Deleted)).toBe(true);
            return patches.getPatches().map(item => item.id).sort();
        });
        if (change === 'read error') {
            await expect(trash.handle(selected)).rejects.toThrow('Cannot read selection');
        } else {
            await trash.handle(selected);
        }
        expect(confirm).toHaveBeenCalledOnce();
        if (unchanged) {
            expect(read).not.toHaveBeenCalled();
        }
        expect(ids()).toEqual(changed ? [] : [deleted]);
        await trash.handle(selected);
        expect(ids()).toEqual(changed ? [] : [deleted, deleted]);
        expect(warnings).toHaveLength(!changed ? 0 : change === 'read error' ? 1 : 2);
        if (changed) {
            const expected = change === 'expired' || rowMenu || explicit ? ['2'] : ['2', '3'];
            await waitForRows(table, () => table.objects.map(item => item.id).sort(), expected);
            const fresh = rowMenu
                ? selection.buildSelectionObject([table.objects[0]], true)
                : selection.buildMenuSelection().selection;
            await trash.handle(fresh);
            expect(ids()).toEqual([expected]);
        }
    });

    it.each([true, false].flatMap(grouped => [true, false].flatMap(exclude => ['unchanged', 'count unknown', 'count unknown and added', 'first scanned', 'unloaded scanned', 'added', 'replaced and reloaded'].flatMap(change => ['delete', 'status', 'payment'].map(action => ({ grouped, exclude, change, action }))))))('only changes a partly loaded selection that is unchanged since the menu opened (grouped: $grouped, exclude: $exclude, $change, $action)', async ({ grouped, exclude, change, action }) => {
        const { manager, store, order, fetcher } = useGroupedSelection();
        const second = new WebshopManager({
            user: { id: 'scanner' },
            auth: { canAccessWebshop: () => true, canAccessWebshopTickets: () => true },
        } as unknown as SessionContext, manager.preview);
        const table = reactive(new TableObjectFetcher({ objectFetcher: fetcher, maxLimit: 2 })) as unknown as TableObjectFetcher<PrivateOrderWithTickets>;
        const status = new Column<PrivateOrderWithTickets, OrderStatus>({ name: 'status', getValue: item => item.status });
        const column = getOrderListFields([status]).find(field => field.id === 'status')!;
        const selection = createApp({}).runWithContext(() => useTableSelection(
            { tableObjectFetcher: table, actions: [] }, ref(true), ref(true), vi.fn(), ref(true),
        ));
        vi.spyOn(second.tickets, 'trySavePatches').mockResolvedValue();
        vi.spyOn(manager, 'backgroundReloadWebshop').mockImplementation(() => {});
        const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(true);
        onTestFinished(() => {
            confirm.mockRestore();
            second.closeDatabase();
            table.destroy();
        });
        const rows = Array.from({ length: 8 }, (_, index) => order(String(index + 1), OrderStatus.Created, index + 1));
        const tickets = rows.map(row => TicketPrivate.create({
            orderId: row.id, secret: 'ticket-' + row.id, index: 1, total: 1, scannedAt: row.id === '8' ? new Date('2026-01-02') : null,
        }));
        const scan = (id: string, scannedAt: Date | null) => {
            const { secret, id: ticketId } = tickets[Number(id) - 1];
            return TicketPrivate.patch({ id: ticketId, secret, scannedAt });
        };
        await store.putAll(rows);
        await new WebshopTicketsStore({ database: manager.database }).putAll(tickets);
        table.minimumLimit = 3;
        table.setFilter({ ticketScanStatus: { $in: ['none'] } });
        table.setSort([{ key: 'number', order: ASC }], grouped ? { column, direction: ASC } : null);
        table.delayFetchUntil = null;
        table.setVisible(0, 0);
        await expect.poll(() => table.totalFilteredCount).toBe(7);
        await waitForRows(table, () => table.objects.length > 0, true);
        await expect.poll(() => table.fetchingData).toBe(false);
        expect(table.objects.length).toBeLessThan(7);
        selection.setShowSelection(true);
        selection.isAllSelected.value = true;
        if (exclude) {
            const row = new VisibleRow<PrivateOrderWithTickets>();
            row.currentIndex = 0;
            row.value = table.objects[0];
            selection.toggleRow(row, false);
        }
        await expect.poll(() => selection.getExpectedSelectionLength()).toBe(exclude ? 6 : 7);
        if (change.startsWith('count unknown')) {
            table.totalFilteredCount = null;
        }
        const selected = selection.buildMenuSelection().selection;
        if (change === 'first scanned') {
            await second.tickets.putPatches([scan('1', new Date())]);
        } else if (change === 'unloaded scanned') {
            await second.tickets.putPatches([scan('7', new Date())]);
        } else if (change.endsWith('added')) {
            await second.tickets.putPatches([scan('8', null)]);
        } else if (change === 'replaced and reloaded') {
            await second.tickets.putPatches([scan('2', new Date()), scan('8', null)]);
            table.reset(true, true);
            await waitForRows(table, () => table.objects.some(item => item.id === '3'), true);
            await expect.poll(() => table.totalFilteredCount).toBe(7);
        }
        const platform = Platform.create({});
        platform.config.featureFlags.push('table-list-view');
        const { builder } = paymentActions(manager, platform);
        const command = action === 'delete'
            ? builder.getActions().find(item => item.icon === 'trash')!
            : action === 'status' ? builder.getStatusActions()[0] : builder.getPaymentActions()[0];
        const writes = vi.spyOn(builder, action === 'payment' ? 'markPaid' : 'markAs').mockResolvedValue();
        const warnings = collectWarnings();
        await command.handle(selected);
        await command.handle(selected);
        const changed = writes.mock.calls.map(([orders]) => orders.map(item => item.id).sort());
        // Scanning an excluded order does not change the selection.
        const allowed = change === 'unchanged' || change === 'count unknown' || (change === 'first scanned' && exclude);
        const ids = exclude ? ['2', '3', '4', '5', '6', '7'] : ['1', '2', '3', '4', '5', '6', '7'];
        expect(changed).toEqual(allowed ? [ids, ids] : []);
        expect(warnings).toHaveLength(allowed ? 0 : 2);
    });

    it('uses the stored payment status for a row menu when another tab changed it', async () => {
        const { store, displayed, request, unpaid, selection } = await usePaymentSelection(true);
        const update = displayed.clone();
        update.balanceItems[0].payments[0].payment.status = PaymentStatus.Succeeded;
        update.updatePricePaid();
        await store.putAll([update]);
        request.mockResolvedValue({ data: [] });
        await unpaid.handle({ ...selection(false), isPageCurrent: () => Promise.resolve(false) });
        expect(request).toHaveBeenCalledOnce();
    });

    it.each(['before', 'during'])('stops an open menu without a message when the webshop closes %s the selection check', async (step) => {
        const { manager, fetcher, displayed, request, paid, selection, resultToasts } = await usePaymentSelection(true);
        const menu = selection(false);
        const page = await fetcher.fetch(menu.filter);
        const invalidateQuery = vi.fn();
        const handle = () => step === 'before'
            ? paid.handle({ ...menu, isPageCurrent: page.isCurrent, invalidateQuery })
            : paid.handle({
                    ...menu, markedRows: new Map(), markedRowsAreSelected: false, invalidateQuery,
                    shownInverseSelection: { loadedIds: [displayed.id], count: null },
                    isPageCurrent: async () => {
                        manager.closeDatabase();
                        return false;
                    },
                });
        if (step === 'before') {
            manager.closeDatabase();
        }
        const open = vi.spyOn(window.indexedDB, 'open');
        onTestFinished(() => open.mockRestore());
        await expect(handle()).rejects.toMatchObject({ name: 'AbortError' });
        expect(open).not.toHaveBeenCalled();
        expect(request).not.toHaveBeenCalled();
        expect(invalidateQuery).not.toHaveBeenCalled();
        expect(resultToasts).toHaveLength(0);
    });

    it('keeps the click order of ungrouped choices after rechecking the filter', async () => {
        const { store, fetcher, order } = useGroupedSelection();
        const table = new TableObjectFetcher({ objectFetcher: fetcher });
        onTestFinished(() => table.destroy());
        table.sort = [{ key: 'number', order: DESC }];
        table.baseFilter = excluded;
        const orders = ['c', 'b', 'a'].map((id, i) => order(id, OrderStatus.Created, 3 - i));
        await store.putAll(orders);
        table.objects = orders;
        table.totalFilteredCount = orders.length;
        const selection = createApp({}).runWithContext(() => useTableSelection(
            { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(), ref(true),
        ));
        for (const index of [1, 0, 2]) {
            const row = new VisibleRow<PrivateOrderWithTickets>();
            row.currentIndex = index;
            row.value = orders[index];
            selection.toggleRow(row, true);
        }
        const choices = selection.buildSelectionObject();
        expect([...choices.markedRows.keys()]).toEqual(['b', 'c', 'a']);
        await store.putAll([order('c', OrderStatus.Completed, 3)]);
        const action = new InMemoryTableAction<PrivateOrderWithTickets>({ handler: vi.fn() });
        const { items } = await action.getSelection(choices, {});
        expect(items.map(item => item.id)).toEqual(['b', 'a']);
    });

    it.each([false, true])('normalizes selected order IDs only once per filter and candidate (ticket filter: %s)', async (tickets) => {
        const { store, fetcher, order, sort } = useGroupedSelection();
        const orders = Array.from({ length: 200 }, (_, i) => order('order-' + i, OrderStatus.Created, i + 1));
        await store.putAll(orders);
        const selected = orders.filter((_, i) => i % 2 === 0);
        const ids = selected.map(item => item.id.toUpperCase());
        const normalize = vi.spyOn(StringCompare, 'normalizeForEquality');
        onTestFinished(() => normalize.mockRestore());
        const request = new LimitedFilteredRequest({
            sort,
            limit: 200,
            filter: tickets ? { id: { $in: ids }, ticketScanStatus: 'none' } : { id: { $in: ids } },
        });
        const { results } = await fetcher.fetch(request, { bulk: true });
        expect(results.map(item => item.id)).toEqual(selected.map(item => item.id));
        // The ticket filter also checks the decoded candidates, after the index lookup.
        const comparisons = normalize.mock.calls.filter(([value]) => value.startsWith('order-'));
        expect(comparisons.length).toBeLessThanOrEqual(orders.length + ids.length + (tickets ? ids.length * 2 : 0));
    });

    it.each([false, true])('checks the order version in columns after leaving a group (indexed filter: %s)', async (indexed) => {
        const { manager, store, fetcher, order } = useGroupedSelection();
        const initial = Array.from({ length: 12 }, (_, i) => order(String(i + 1), OrderStatus.Created, i + 1));
        await store.putAll(initial);
        const filter = indexed ? excluded : OrderRequiredFilterHelper.getDefault(manager.preview.id);
        const table = new TableObjectFetcher({ objectFetcher: fetcher, maxLimit: 10 });
        onTestFinished(() => table.destroy());
        table.baseFilter = filter;
        const status = new Column<PrivateOrderWithTickets, OrderStatus>({ name: 'status', getValue: item => item.status });
        const column = getOrderListFields([status]).find(field => field.id === 'status')!;
        const sort: SortList = [{ key: 'number', order: DESC }];
        table.setSort(sort, { column, direction: ASC });
        table.delayFetchUntil = null;
        table.currentEndIndex = 9;
        await table.fetchIfNeeded();
        expect(table.objects).toHaveLength(10);
        await expect.poll(() => table.totalFilteredCount).toBe(12);
        table.currentEndIndex = -1;
        table.setSort(sort);
        table.delayFetchUntil = null;
        table.currentEndIndex = 9;
        await table.fetchIfNeeded();
        expect(table.objects).toHaveLength(10);
        const check = table.firstPageVersionCheck;
        expect(await check?.()).toBe(true);

        const legacy = useOrdersObjectFetcher(manager, {}, () => false);
        const page = await legacy.fetch(new LimitedFilteredRequest({ limit: 10, sort: legacy.extendSort!(sort), filter }), { signal: new AbortController().signal });
        expect(page.isCurrent).toBeUndefined();
        expect(page.results.map(row => row.id)).toEqual(table.objects.map(row => row.id));

        await store.delete('1');
        await store.putAll([order('new', OrderStatus.Created, 1)]);
        expect(await fetcher.fetchCount(new CountFilteredRequest({ filter }))).toBe(12);
        expect(await check?.()).toBe(false);
    });

    it.each(['before page', 'during menu', 'reopen group', 'pending menu', 'after menu', 'toolbar', 'after menu excluded'])('checks ticket swaps around the first hidden page (%s)', async (step) => {
        const { manager, store, fetcher, order } = useGroupedSelection();
        const table = reactive(new TableObjectFetcher({ objectFetcher: fetcher })) as unknown as TableObjectFetcher<PrivateOrderWithTickets>;
        const tickets = new WebshopTicketsStore({ database: manager.database });
        const orders = [order('a', OrderStatus.Prepared, 1), order('b', OrderStatus.Prepared, 2), order('c', OrderStatus.Created, 3)];
        await store.putAll(orders);
        const toolbar = step === 'toolbar';
        const afterExclusion = step === 'after menu excluded';
        const pendingMenu = step === 'pending menu';
        const exclude = step !== 'during menu' && step !== 'after menu';
        const initial = orders.map(item => TicketPrivate.create({
            orderId: item.id, secret: 'ticket-' + item.id, index: 1, total: 1, scannedAt: item.id === 'a' || (pendingMenu && item.id === 'c') ? null : new Date(),
        }));
        await tickets.putAll(initial);
        table.sort = [{ key: 'status', order: ASC }, { key: 'number', order: ASC }];
        table.setCollapsedFilter({ $not: { status: { $in: [OrderStatus.Prepared, OrderStatus.Created] } } });
        table.objects = orders;
        table.totalFilteredCount = orders.length;
        const selection = createApp({}).runWithContext(() => useTableSelection(
            { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(),
        ));
        selection.isAllSelected.value = true;
        if (exclude) {
            const row = new VisibleRow<PrivateOrderWithTickets>();
            row.currentIndex = pendingMenu || toolbar || afterExclusion ? 2 : 0;
            row.value = orders[row.currentIndex];
            selection.toggleRow(row, false);
        }
        let release!: () => void;
        const pending = new Promise<void>(resolve => release = resolve);
        onTestFinished(() => {
            release();
            table.destroy();
        });
        const delayed = vi.fn(async () => pending);
        const counted = vi.fn();
        const count = fetcher.fetchCount.bind(fetcher);
        vi.spyOn(fetcher, 'fetchCount').mockImplementation(async (request, options) => {
            const exclusion = JSON.stringify(request.filter)?.includes('"id"');
            if (step === 'before page' && !exclusion) {
                await pending;
            }
            const result = await count(request, options);
            if (exclusion) {
                counted();
            }
            return result;
        });
        const fetch = fetcher.fetch.bind(fetcher);
        vi.spyOn(fetcher, 'fetch').mockImplementation(async (request, options) => {
            const hold = !toolbar && !afterExclusion && step !== 'after menu' && !delayed.mock.calls.length && (step === 'during menu' ? options?.bulk : options?.uncollapsedQuery);
            if (hold && step !== 'reopen group' && !pendingMenu) {
                await delayed();
            }
            const page = await fetch(request, options);
            if (hold && (step === 'reopen group' || pendingMenu)) {
                await delayed();
            }
            return page;
        });
        table.currentEndIndex = 0;
        table.setFilter({ ticketScanStatus: { $in: ['none'] } });
        table.delayFetchUntil = null;
        const loading = table.fetchIfNeeded();
        if (exclude) {
            await expect.poll(() => counted.mock.calls.length).toBe(1);
        }
        if (step !== 'before page') {
            await expect.poll(() => table.visibleCount).toBe(0);
            await expect.poll(() => table.totalFilteredCount).toBe(pendingMenu ? 2 : 1);
        }
        if (!exclude || toolbar || afterExclusion) {
            await loading;
            expect(table.firstPageVersionCheck).toBeDefined();
        }
        const reset = vi.spyOn(table, 'reset');
        const opened = step === 'after menu' || afterExclusion ? await selection.buildMenuSelection() : undefined;
        const opening = step === 'during menu' ? selection.buildMenuSelection() : undefined;
        if (opened) {
            expect([...opened.singleSelection!.markedRows.keys()]).toEqual(['a']);
        } else if (!toolbar) {
            await expect.poll(() => delayed.mock.calls.length).toBe(1);
        }
        await tickets.putAll(initial.slice(0, 2).map(item => item.patch(TicketPrivate.patch({
            id: item.id, secret: item.secret, scannedAt: item.scannedAt ? null : new Date(),
        }))));
        if (step === 'reopen group') {
            table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Prepared } } }, { key: OrderStatus.Created, start: 0 });
        }
        if (pendingMenu) {
            expect(table.firstPageVersionCheck).toBeUndefined();
            expect(await selection.buildMenuSelection()).toBeUndefined();
        }
        release();
        await loading;
        if (toolbar || afterExclusion) {
            const change = new InMemoryTableAction<PrivateOrderWithTickets>({ allowAutoSelectAll: false, handler: vi.fn() });
            if (afterExclusion) {
                expect(opened!.selection.markedRows.size).toBe(1);
                await change.handle(opened!.selection);
                expect(change.handler).not.toHaveBeenCalled();
                await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
            }
            const menu = await selection.buildMenuSelection(!toolbar);
            expect(menu?.actions?.map(action => action.name)).toEqual([$t('Selectie wissen en vernieuwen')]);
            await change.handle(menu!.selection);
            expect(change.handler).not.toHaveBeenCalled();
            expect(selection.hasSelection.value).toBe(false);
            return;
        }
        if (step === 'after menu') {
            const change = new InMemoryTableAction<PrivateOrderWithTickets>({ allowAutoSelectAll: false, handler: vi.fn() });
            await change.handle(opened!.selection);
            expect(change.handler).not.toHaveBeenCalled();
            expect(reset).toHaveBeenCalledOnce();
        } else {
            if (step === 'during menu') {
                expect(await opening).toBeUndefined();
                expect(reset).toHaveBeenCalledOnce();
                await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
                const recovery = (await selection.buildMenuSelection())!;
                expect(recovery.actions?.map(action => action.name)).toEqual([$t('Selectie wissen en vernieuwen')]);
                const change = new InMemoryTableAction<PrivateOrderWithTickets>({ allowAutoSelectAll: false, handler: vi.fn() });
                await change.handle(recovery.selection);
                expect(change.handler).not.toHaveBeenCalled();
                await recovery.actions![0].handle(recovery.selection);
                await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
                selection.isAllSelected.value = true;
            }
            await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
            await expect.poll(() => selection.getExpectedSelectionLength()).toBe(1);
            const menu = await selection.buildMenuSelection();
            expect([...menu!.singleSelection!.markedRows.keys()]).toEqual(['b']);
        }
    });

    it.each(['download', 'local patches', 'after filter change', 'collapsed', 'delayed first page', 'delayed first page with count', 'delayed first page failed'])('blocks status changes when ticket scans swap two matches during a delayed exclusion count (%s)', async (source) => {
        const { manager, store, fetcher, order } = useGroupedSelection();
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const tickets = new WebshopTicketsStore({ database: second.database });
        const table = reactive(new TableObjectFetcher({ objectFetcher: fetcher })) as unknown as TableObjectFetcher<PrivateOrderWithTickets>;
        table.minimumLimit = 1;
        onTestFinished(() => {
            table.destroy();
            second.database.close();
        });
        const orders = [1, 2, 3].map(i => order(String(i), OrderStatus.Created, i));
        if (source.startsWith('delayed first page')) {
            orders[0].status = orders[2].status = OrderStatus.Prepared;
        }
        await store.putAll(orders);
        const [first, other, last] = orders.map(item => TicketPrivate.create({
            orderId: item.id, secret: 'ticket-' + item.id, index: 1, total: 1, scannedAt: item.id === '3' ? new Date() : null,
        }));
        await tickets.putAll([first, other, last]);
        table.sort = [{ key: 'status', order: ASC }, { key: 'number', order: DESC }];
        const firstPagePending = source.startsWith('delayed first page');
        const filtered = firstPagePending || source === 'after filter change' || source === 'collapsed';
        const filter = { ticketScanStatus: { $in: ['none'] } };
        if (filtered) {
            table.objects = orders;
            table.totalFilteredCount = orders.length;
        } else {
            table.baseFilter = filter;
            table.reset();
            table.currentEndIndex = 0;
            await table.fetchIfNeeded();
            await expect.poll(() => table.totalFilteredCount).toBe(2);
            expect(table.objects.map(value => value.id)).toEqual(['2']);
        }
        const selection = createApp({}).runWithContext(() => useTableSelection(
            { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(),
        ));
        selection.isAllSelected.value = true;
        const row = new VisibleRow<PrivateOrderWithTickets>();
        row.currentIndex = 0;
        const count = fetcher.fetchCount.bind(fetcher);
        let resume!: () => void;
        const pending = new Promise<void>(resolve => resume = resolve);
        onTestFinished(() => resume());
        const delayed = vi.fn(async () => pending);
        vi.spyOn(fetcher, 'fetchCount').mockImplementation(async (request, options) => {
            if (!delayed.mock.calls.length && JSON.stringify(request.filter)?.includes('"id"')) {
                await delayed();
                if (source === 'delayed first page') {
                    throw new Error('Selection count unavailable');
                }
            }
            return count(request, options);
        });
        const firstPage = vi.fn();
        let release!: () => void;
        const loading = new Promise<void>(resolve => release = resolve);
        onTestFinished(() => release());
        if (firstPagePending) {
            const fetch = fetcher.fetch.bind(fetcher);
            vi.spyOn(fetcher, 'fetch').mockImplementation(async (request, options) => {
                const page = await fetch(request, options);
                if (options?.uncollapsedQuery) {
                    firstPage();
                    await loading;
                    if (source === 'delayed first page failed') {
                        throw new Error('First page unavailable');
                    }
                }
                return page;
            });
            table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Prepared } } });
        }
        if (filtered) {
            for (const item of orders.slice(0, 2)) {
                row.value = item;
                selection.toggleRow(row, false);
            }
            table.currentEndIndex = 0;
            if (source === 'collapsed') {
                table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Created } } });
            }
            table.setFilter(filter);
        } else {
            row.value = table.objects[0];
            selection.toggleRow(row, false);
            table.sort = [{ key: 'status', order: ASC }, { key: 'number', order: ASC }];
            table.reset();
        }
        await expect.poll(() => delayed.mock.calls.length).toBe(1);
        if (firstPagePending) {
            await expect.poll(() => firstPage.mock.calls.length).toBe(1);
            expect(table.firstPageVersionCheck).toBeUndefined();
        } else if (source === 'collapsed') {
            await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
            await expect.poll(() => table.visibleCount).toBe(0);
            expect(await table.fetchGroupCount({ status: { $eq: OrderStatus.Created } }, new AbortController().signal)).toBe(2);
        } else {
            await waitForRows(table, () => table.objects.map(value => value.id), [filtered ? '2' : '1']);
        }
        await expect.poll(() => table.totalFilteredCount).toBe(2);
        const original = table.firstPageVersionCheck!;
        if (!filtered) {
            row.value = table.objects[0];
            selection.toggleRow(row, false);
        }
        const replaced = filtered ? first : other;
        const changes = [replaced, last].map(ticket => TicketPrivate.patch({
            id: ticket.id, secret: ticket.secret, scannedAt: ticket.scannedAt ? null : new Date(),
        }));
        if (source === 'download') {
            await tickets.putAll([replaced.patch(changes[0]), last.patch(changes[1])]);
        } else {
            await new WebshopTicketPatchesStore({ database: second.database }).putAll(changes);
        }
        second.database.close();
        if (!firstPagePending) {
            expect(await original()).toBe(false);
        }
        if (source === 'delayed first page failed') {
            release();
            await expect.poll(() => table.errorState?.message).toBe('First page unavailable');
            expect(table.fetchingData).toBe(false);
        }
        resume();
        const menu = await selection.buildMenuSelection();
        expect(await count(new CountFilteredRequest({ filter: table.filter }))).toBe(2);
        const change = new InMemoryTableAction<PrivateOrderWithTickets>({ destructive: true, allowAutoSelectAll: false, handler: vi.fn() });
        await change.handle(menu?.selection ?? selection.buildSelectionObject());
        expect(change.handler).not.toHaveBeenCalled();
        expect(selection.hasSelection.value).toBe(false);
        if (source === 'collapsed') {
            expect((await selection.buildMenuSelection())?.actions).toHaveLength(1);
            table.setCollapsedFilter(null);
            await waitForRows(table, () => table.objects.map(item => item.id), ['3']);
            expect(selection.hasSelection.value).toBe(false);
            row.value = table.objects[0];
            expect(selection.getSelectionValue(row)).toBe(false);
            const again = await selection.buildMenuSelection();
            expect(again?.actions).toHaveLength(1);
            await change.handle(again!.selection);
            expect(change.handler).not.toHaveBeenCalled();
            const reset = vi.spyOn(table, 'reset');
            await again!.actions![0].handle(again!.selection);
            expect(reset).toHaveBeenCalledOnce();
            await expect.poll(() => table.firstPageVersionCheck).toBeDefined();
            expect(await table.firstPageVersionCheck!()).toBe(true);
            expect(selection.hasSelection.value).toBe(false);
            expect((await selection.buildMenuSelection())?.actions).toBeUndefined();
        }
    });

    it('restarts grouped pagination when a move and an insertion mask a missing order', async () => {
        const { store, fetcher, order } = useGroupedSelection();
        const table = new TableObjectFetcher({ objectFetcher: fetcher, maxLimit: 10 });
        onTestFinished(() => table.destroy());
        const initial = Array.from({ length: 20 }, (_, i) => order(String(i + 1), OrderStatus.Created, i + 1));
        await store.putAll(initial);
        const status = new Column<PrivateOrderWithTickets, OrderStatus>({ name: 'status', getValue: item => item.status });
        const column = getOrderListFields([status]).find(field => field.id === 'status')!;
        table.setSort([{ key: 'number', order: ASC }], { column, direction: ASC });
        table.delayFetchUntil = null;
        table.setVisible(0, 9);
        await waitForRows(table, () => table.objects.map(item => item.id), initial.slice(0, 10).map(item => item.id));
        await expect.poll(() => table.totalFilteredCount).toBe(20);

        await store.putAll([order('20', OrderStatus.Created, 0), order('21', OrderStatus.Created, 21)]);
        table.setVisible(0, 19);
        await expect.poll(() => table.totalFilteredCount).toBe(21);
        table.setVisible(0, 20);
        await waitForRows(table, () => table.objects.map(item => item.id), ['20', ...initial.slice(0, 19).map(item => item.id), '21']);
        expect(table.errorState).toBeNull();
    });

    it.each([true, false])('refreshes grouped orders before updating the retained balance (loaded: %s)', async (loaded) => {
        const { store, fetcher, sort, order } = useGroupedSelection();
        const synced = order('a', OrderStatus.Prepared, 1);
        synced.data = OrderData.create({ administrationFee: 100 });
        synced.balanceItems = [BalanceItemWithPrivatePayments.create({
            payments: [BalanceItemPaymentWithPrivatePayment.create({
                price: 100,
                payment: PrivatePayment.create({ method: PaymentMethod.PointOfSale, price: 100 }),
            })],
        })];
        await store.putAll([synced]);
        const marked = order('a', OrderStatus.Created, 1);
        const retained = loaded ? order('a', OrderStatus.Created, 1) : marked;
        retained.tickets = [TicketPrivate.create({ orderId: 'a', secret: 'old', index: 1, total: 1 })];
        const action = new InMemoryTableAction<PrivateOrderWithTickets>({
            handler: ([item]) => {
                expect(item).toBe(retained);
                expect(item.status).toBe(OrderStatus.Prepared);
                expect(item.tickets).toEqual([]);
                expect(item.openBalance).toBe(100);
                expect(item.payments[0].status).toBe(PaymentStatus.Created);
                item.payments[0].status = PaymentStatus.Succeeded;
                item.updatePricePaid();
            },
        });
        await action.handle({
            fetcher,
            filter: new LimitedFilteredRequest({ limit: 2, sort, filter: { id: marked.id } }),
            getLoadedRows: () => loaded ? [retained] : [],
            markedRows: new Map([[marked.id, marked]]),
            markedRowsAreSelected: true,
        });
        expect(retained.openBalance).toBe(0);
        expect(retained.payments[0].status).toBe(PaymentStatus.Succeeded);
    });

    async function usePaymentSelection(listEnabled: boolean) {
        const { manager, store, sort, order } = useGroupedSelection();
        const platform = Platform.create({});
        if (listEnabled) {
            platform.config.featureFlags.push('table-list-view');
        }
        const fetcher = useOrdersObjectFetcher(manager, {}, flag => platform.config.featureFlags.includes(flag));
        const displayed = order('a', OrderStatus.Created, 1);
        const key = `${manager.database.databaseName}:payment-refresh:${displayed.id}`;
        onTestFinished(async () => {
            await Storage.keyValue.removeItem(key);
            await Storage.keyValue.removeItem(key + ':recovered');
            for (const token of Storage.keyValue.keysWithPrefix?.(key + ':pending:') ?? []) {
                await Storage.keyValue.removeItem(token);
            }
        });
        const payment = { id: 'payment', method: PaymentMethod.PointOfSale, price: 100, createdAt: new Date(0), updatedAt: new Date(1000) };
        displayed.data = OrderData.create({ administrationFee: 100 });
        displayed.balanceItems = [BalanceItemWithPrivatePayments.create({
            payments: [BalanceItemPaymentWithPrivatePayment.create({ price: 100, payment: PrivatePayment.create(payment) })],
        })];
        await store.putAll([displayed]);
        const resultToasts: Toast[] = [];
        const show = vi.spyOn(Toast.prototype, 'show').mockImplementation(function (this: Toast) {
            if (this.icon !== 'spinner') {
                resultToasts.push(this);
            }
            return this;
        });
        onTestFinished(() => show.mockRestore());
        const { request, paid, unpaid } = paymentActions(manager, platform);
        const selection = (grouped: boolean) => ({
            fetcher,
            filter: new LimitedFilteredRequest({
                limit: 2,
                sort: grouped ? sort : fetcher.extendSort!([{ key: 'number', order: ASC }]),
                filter: { id: displayed.id },
            }),
            getLoadedRows: () => [displayed],
            markedRows: new Map([[displayed.id, displayed]]),
            markedRowsAreSelected: true,
        });
        return { manager, store, fetcher, displayed, payment, request, paid, unpaid, selection, sort, platform, resultToasts };
    }

    function paymentActions(manager: WebshopManager, platform: Platform) {
        const request = vi.fn();
        const builder = new OrderActionBuilder({
            webshopManager: manager,
            organizationManager: new OrganizationManager({ authenticatedServer: { request } } as unknown as SessionContext),
            platform,
            present: vi.fn(),
        });
        const [paid, unpaid] = builder.getPaymentActions();
        return { request, paid, unpaid, builder };
    }

    it.each([false, true])('checks the order again after asking to send a payment e-mail (canceled in another tab: %s)', async (canceled) => {
        const { store, displayed, request, paid, selection, sort, resultToasts } = await usePaymentSelection(true);
        displayed.balanceItems[0].payments[0].payment.method = PaymentMethod.Transfer;
        displayed.data.paymentMethod = PaymentMethod.Transfer;
        await store.putAll([displayed]);
        const confirm = vi.spyOn(CenteredMessage, 'confirm').mockImplementationOnce(async () => {
            if (canceled) {
                const update = displayed.clone();
                update.status = OrderStatus.Canceled;
                await store.putAll([update]);
            }
            return true;
        });
        onTestFinished(() => confirm.mockRestore());
        request.mockResolvedValue({ data: [] });
        await paid.handle({
            ...selection(true),
            filter: new LimitedFilteredRequest({ limit: 2, sort, filter: { id: displayed.id, status: { $in: [OrderStatus.Created] } } }),
        });
        expect(confirm).toHaveBeenCalledOnce();
        expect(request).toHaveBeenCalledTimes(canceled ? 0 : 1);
        expect(resultToasts.filter(toast => toast.icon === 'warning yellow')).toHaveLength(canceled ? 1 : 0);
    });

    it.each([false, true])('refreshes the unpaid list after payment so the next grouped row can be opened (failed writes: %s)', async (failed) => {
        const { manager, store, fetcher, displayed, payment, request, paid } = await usePaymentSelection(true);
        const other = PrivateOrderWithTickets.create({
            id: 'b', number: 2, webshopId: displayed.webshopId, status: OrderStatus.Created,
            data: OrderData.create({ administrationFee: 100 }),
        });
        await store.putAll([other]);
        const table = new TableObjectFetcher({ objectFetcher: fetcher });
        const selection = createApp({}).runWithContext(() => useTableSelection(
            { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(),
        ));
        const updated: string[] = [];
        manager.orders.eventBus.addListener(table, 'invalidated', () => table.reset(true, true));
        manager.orders.eventBus.addListener(table, 'fetched', (orders) => {
            updated.push(...orders.map(item => item.id));
            table.reset(true, true);
        });
        onTestFinished(() => {
            manager.orders.eventBus.removeListener(table);
            table.destroy();
        });
        table.sort = [{ key: 'status', order: ASC }, { key: 'number', order: ASC }];
        table.baseFilter = {
            status: { $not: { $in: [OrderStatus.Canceled, OrderStatus.Deleted] } },
            amountToPay: { $gt: 0 },
        };
        table.reset();
        table.currentEndIndex = 1;
        await table.fetchIfNeeded();
        expect(table.objects.map(item => item.id)).toEqual(['a', 'b']);
        const verify = vi.spyOn(manager.orders.apiClient, 'getById');
        if (failed) {
            const write = vi.spyOn(OrdersStore.prototype, 'putAll').mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
            onTestFinished(() => write.mockRestore());
            const fresh = displayed.clone();
            fresh.payments[0].status = PaymentStatus.Succeeded;
            fresh.updatePricePaid();
            verify.mockResolvedValue(fresh);
        }
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
        await paid.handle(selection.buildSelectionObject([table.objects[0]], true));
        await waitForRows(table, () => table.objects.map(item => item.id), ['b']);
        await expect.poll(() => table.fetchingData).toBe(false);

        const opened: string[] = [];
        const open = new InMemoryTableAction<PrivateOrderWithTickets>({
            singleSelection: true,
            handler: ([item]) => {
                opened.push(item.id);
            },
        });
        await open.handle(selection.buildSelectionObject([table.objects[0]], true));
        expect(opened).toEqual(['b']);
        expect(updated).toEqual(['a']);
        expect(verify).toHaveBeenCalledTimes(failed ? 1 : 0);
        expect(table.objects.map(item => item.id)).toEqual(['b']);
        expect(table.totalFilteredCount).toBe(1);
        expect(table.totalCount).toBe(2);
    });

    it.each([
        { listEnabled: true, grouped: true },
        { listEnabled: true, grouped: false },
        { listEnabled: false, grouped: false },
    ])('keeps confirmed payments across consecutive actions (list enabled: $listEnabled, initially grouped: $grouped)', async ({ listEnabled, grouped }) => {
        const { store, displayed, payment, request, paid, unpaid, selection } = await usePaymentSelection(listEnabled);
        request.mockImplementationOnce(async () => {
            // A sync finishes while the payment request is in flight.
            const synced = (await store.get(displayed.id))!;
            synced.status = OrderStatus.Prepared;
            await store.putAll([synced]);
            return { data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] };
        }).mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Created })] });
        await paid.handle(selection(grouped));
        expect(displayed.openBalance).toBe(0);
        const stored = (await store.get(displayed.id))!;
        expect(stored.status).toBe(OrderStatus.Prepared);
        expect(stored.openBalance).toBe(listEnabled ? 0 : 100);

        await unpaid.handle(selection(listEnabled));
        expect(request).toHaveBeenCalledTimes(2);
        expect(displayed.status).toBe(listEnabled ? OrderStatus.Prepared : OrderStatus.Created);
        expect(displayed.openBalance).toBe(100);
        expect((await store.get(displayed.id))!.payments[0].status).toBe(PaymentStatus.Created);
    });

    it('reverses a confirmed payment immediately after a rejected local write without repeating the PATCH', async () => {
        const { store, displayed, payment, request, paid, unpaid, selection } = await usePaymentSelection(true);
        const write = vi.spyOn(OrdersStore.prototype, 'putAll').mockRejectedValueOnce(new Error('Write failed'));
        onTestFinished(() => write.mockRestore());
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] })
            .mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Created })] });

        await paid.handle(selection(true));
        expect(displayed.openBalance).toBe(0);
        await unpaid.handle(selection(true));
        expect(request).toHaveBeenCalledTimes(2);
        expect(request.mock.calls[0][0]).toMatchObject({ method: 'PATCH', body: { changes: [{ patch: { id: payment.id, status: PaymentStatus.Succeeded } }] } });
        expect(request.mock.calls[1][0]).toMatchObject({ method: 'PATCH', body: { changes: [{ patch: { id: payment.id, status: PaymentStatus.Created } }] } });
        expect(displayed.openBalance).toBe(100);
        expect((await store.get(displayed.id))!.openBalance).toBe(100);
    });

    it('does not reuse a stale payment while local writes keep failing', async () => {
        const { manager, displayed, payment, request, paid, unpaid, selection } = await usePaymentSelection(true);
        const write = vi.spyOn(OrdersStore.prototype, 'putAll').mockRejectedValue(new Error('Write failed'));
        onTestFinished(() => write.mockRestore());
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] })
            .mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Created })] });

        await paid.handle(selection(true));
        const recover = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementation(async () => displayed.clone());
        const human = $t('De betaalgegevens van deze bestelling zijn niet bijgewerkt op dit toestel. Vernieuw de bestellingen en probeer opnieuw.');
        for (const read of [
            () => manager.orders.get(displayed.id),
            () => manager.orders.getAllRaw(),
            () => unpaid.handle(selection(true)),
        ]) {
            const error = await read().catch((e: unknown) => e);
            expect(error).toMatchObject({ code: 'loading_failed', message: 'Local order payment data is stale', human });
            expect(Toast.fromError(error).message).toBe(human);
        }
        expect(request).toHaveBeenCalledOnce();
        expect(displayed.openBalance).toBe(0);

        expect(recover).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        write.mockRestore();
        await unpaid.handle(selection(true));
        expect(recover).toHaveBeenCalledTimes(2);
        expect(request).toHaveBeenCalledTimes(2);
        expect(displayed.openBalance).toBe(100);
    });

    it.each([
        { writeFails: false, syncFirst: false },
        { writeFails: true, syncFirst: false },
        { writeFails: false, syncFirst: true },
        { writeFails: true, syncFirst: true },
    ])('keeps the newest payment across sync and a confirmed PATCH (write fails: $writeFails, sync first: $syncFirst)', async ({ writeFails, syncFirst }) => {
        const { manager, store, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const snapshot = (await store.get(displayed.id))!;
        snapshot.status = OrderStatus.Prepared;
        const getAllUpdated = vi.spyOn(manager.orders.apiClient, 'getAllUpdated');
        const sync = async (order: PrivateOrder) => {
            getAllUpdated.mockImplementationOnce(async ({ onResultsReceived }) => {
                await onResultsReceived([order]);
            });
            await manager.orders.fetchAllUpdated();
        };
        const write = vi.spyOn(OrdersStore.prototype, 'putAll');
        onTestFinished(() => write.mockRestore());
        request.mockImplementationOnce(async () => {
            if (syncFirst) {
                await sync(snapshot.clone());
            }
            if (writeFails) {
                write.mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
            }
            return { data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded, updatedAt: new Date(2000) })] };
        });
        await paid.handle(selection(true));
        expect(displayed.openBalance).toBe(0);
        if (writeFails) {
            await expect(manager.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        }

        const fetched: PrivateOrder[] = [];
        manager.orders.eventBus.addListener(fetched, 'fetched', (orders) => {
            fetched.push(...orders);
        });
        onTestFinished(() => manager.orders.eventBus.removeListener(fetched));
        await sync(snapshot.clone());
        for (const current of [fetched[0], (await manager.orders.get(displayed.id))!]) {
            expect(current.status).toBe(OrderStatus.Prepared);
            expect(current.payments[0].status).toBe(PaymentStatus.Succeeded);
            expect(current.payments[0].updatedAt).toEqual(new Date(2000));
            expect(current.openBalance).toBe(0);
        }

        // A more recent change on another device must still win, even if an old page follows it.
        const newer = snapshot.clone();
        newer.payments[0].updatedAt = new Date(3000);
        const status = syncFirst ? PaymentStatus.Pending : PaymentStatus.Failed;
        newer.payments[0].status = status;
        await sync(newer);
        await sync(snapshot);
        const stored = (await manager.orders.get(displayed.id))!;
        const latest = stored.balanceItems[0].payments[0].payment;
        expect(latest.status).toBe(status);
        expect(latest.updatedAt).toEqual(new Date(3000));
        expect(stored.openBalance).toBe(100);
        expect(request).toHaveBeenCalledOnce();
    });

    it.each([
        { writeFails: false, isFetchAll: false },
        { writeFails: true, isFetchAll: false },
        { writeFails: false, isFetchAll: true },
    ])('verifies conflicting same-second payments during sync (write fails: $writeFails, full sync: $isFetchAll)', async ({ writeFails, isFetchAll }) => {
        const { manager, store, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const snapshot = (await store.get(displayed.id))!;
        const write = vi.spyOn(OrdersStore.prototype, 'putAll');
        onTestFinished(() => write.mockRestore());
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });

        const verify = vi.spyOn(manager.orders.apiClient, 'getById');
        const sync = vi.spyOn(manager.orders.apiClient, 'getAllUpdated');
        sync.mockImplementationOnce(async ({ onResultsReceived }) => {
            if (writeFails) {
                write.mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
            }
            await paid.handle(selection(true));
            expect(displayed.openBalance).toBe(0);
            if (!writeFails) {
                verify.mockResolvedValueOnce(displayed.clone());
            }
            await onResultsReceived([snapshot.clone()]);
        });
        await manager.orders.fetchAllUpdated({ isFetchAll });
        if (writeFails) {
            // The first page predates the failed writes and cannot clear their marker.
            expect(await store.paymentInvalidation(displayed.id)).toBeTruthy();
            await expect(manager.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
            expect(verify).not.toHaveBeenCalled();
            verify.mockResolvedValueOnce(snapshot.clone());
        } else {
            expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
            expect((await manager.orders.get(displayed.id))!.openBalance).toBe(0);
        }
        // A reversal on another device can have the same timestamp as the PATCH.
        sync.mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([snapshot.clone()]);
        });
        await manager.orders.fetchAllUpdated();
        expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        expect(await store.paymentInvalidation(displayed.id)).toBeNull();
        const stored = (await manager.orders.get(displayed.id))!;
        expect(stored.payments[0].status).toBe(PaymentStatus.Created);
        expect(stored.openBalance).toBe(100);
        expect(request).toHaveBeenCalledOnce();
    });

    it('accepts a same-second reversal fetched after both local payment writes failed', async () => {
        const { manager, store, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const reversal = (await store.get(displayed.id))!;
        const write = vi.spyOn(OrdersStore.prototype, 'putAll')
            .mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
        onTestFinished(() => write.mockRestore());
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
        await paid.handle(selection(true));
        expect(displayed.openBalance).toBe(0);
        await expect(manager.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(reversal);
        expect((await manager.orders.fetchById(displayed.id))!.openBalance).toBe(100);
        expect((await manager.orders.get(displayed.id))!.openBalance).toBe(100);
    });

    it.each([false, true])('protects a payment against an older write from a second store (write fails: %s)', async (writeFails) => {
        const { manager, store, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const stale = (await store.get(displayed.id))!;
        stale.status = OrderStatus.Prepared;
        const other = stale.clone();
        other.id = 'b';
        other.number = 2;
        other.payments[0].id = 'unrelated';
        await store.putAll([other]);
        const write = vi.spyOn(OrdersStore.prototype, 'putAll');
        onTestFinished(() => write.mockRestore());
        if (writeFails) {
            write.mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
        }
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded, updatedAt: new Date(2000) })] });
        await paid.handle(selection(true));
        expect(displayed.openBalance).toBe(0);

        const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
        onTestFinished(() => reads.mockRestore());
        const second = new WebshopManager({} as SessionContext, manager.preview);
        try {
            // After a successful write even a separate connection must see the stored confirmation.
            const writer = writeFails ? store : new OrdersStore({ database: second.database });
            await writer.putAll([stale, other]);
        } finally {
            second.database.close();
        }
        const orderReads = reads.mock.calls.flatMap(([id], i) => {
            const source = reads.mock.contexts[i] as IDBObjectStore;
            return source.name === OrdersStore.storeName ? [[id, source.transaction.mode]] : [];
        });
        if (writeFails) {
            expect(stale.openBalance).toBe(0);
            await expect(manager.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
            vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(stale.clone());
            await manager.orders.fetchById(displayed.id);
        }
        const stored = (await manager.orders.get(displayed.id))!;
        expect(stored.status).toBe(OrderStatus.Prepared);
        expect(stored.payments[0].status).toBe(PaymentStatus.Succeeded);
        expect(stored.openBalance).toBe(0);
        expect(orderReads).toEqual([[displayed.id, 'readwrite']]);
    });

    it.each([1, 101])('skips individual revision reads for unrelated orders after %i local payments', async (size) => {
        const { manager, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
        await paid.handle(selection(true));
        const page = Array.from({ length: 100 }, (_, i) => {
            const item = displayed.clone();
            item.id = 'other-' + i;
            item.number = i + 2;
            item.payments[0].id = 'payment-' + i;
            return item;
        });
        if (size > 1) {
            const tracked = page.map((item, index) => {
                const earlier = item.clone();
                earlier.id = 'earlier-' + index;
                return earlier;
            });
            await manager.orders.paymentSnapshot(tracked, tracked.map(item => item.payments[0].id));
        }
        const keys = vi.spyOn(IDBObjectStore.prototype, 'getAllKeys');
        onTestFinished(() => keys.mockRestore());
        const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
        onTestFinished(() => reads.mockRestore());
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived(page);
            await onResultsReceived(page.map((item) => {
                const next = item.clone();
                next.id += '-next';
                return next;
            }));
        });
        await manager.orders.fetchAllUpdated();
        expect(reads.mock.calls.filter(([key]) => Array.isArray(key) && typeof key[1] === 'string' && key[1].startsWith('other-'))).toHaveLength(0);
        expect(keys).toHaveBeenCalledOnce();
    });

    it.each([false, true])('avoids order reads and verification on consecutive sync pages without a local payment action (full sync: %s)', async (isFetchAll) => {
        const { manager, displayed } = await usePaymentSelection(true);
        const other = displayed.clone();
        other.id = 'b';
        other.number = 2;
        other.payments[0].id = 'other';
        const verify = vi.spyOn(manager.orders.apiClient, 'getById');
        const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
        const batches = vi.spyOn(IDBObjectStore.prototype, 'getAll');
        onTestFinished(() => {
            reads.mockRestore();
            batches.mockRestore();
        });
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([displayed.clone()]);
            await onResultsReceived([other]);
        });
        await manager.orders.fetchAllUpdated({ isFetchAll });
        expect([...reads.mock.contexts, ...batches.mock.contexts].filter(store => (store as IDBObjectStore).name === OrdersStore.storeName)).toHaveLength(0);
        expect(verify).not.toHaveBeenCalled();
    });

    it.each([
        { reversalFirst: false, fails: false, timestamp: 2000, remoteOnly: false },
        { reversalFirst: true, fails: false, timestamp: 2000, remoteOnly: false },
        { reversalFirst: false, fails: true, timestamp: 2000, remoteOnly: false },
        { reversalFirst: true, fails: true, timestamp: 2000, remoteOnly: false },
        { reversalFirst: true, fails: false, timestamp: 1000, remoteOnly: false },
        { reversalFirst: false, fails: false, timestamp: 1000, remoteOnly: false },
        { reversalFirst: true, fails: false, timestamp: 1000, remoteOnly: true },
        { reversalFirst: false, fails: false, timestamp: 1000, remoteOnly: true },
    ])('verifies same-second sync conflicts across stores (reversal saved first: $reversalFirst, GET fails: $fails, timestamp: $timestamp, remote only: $remoteOnly)', async ({ reversalFirst, fails, timestamp, remoteOnly }) => {
        const { manager, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const reversal = displayed.clone();
        if (!remoteOnly) {
            request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
            await paid.handle(selection(true));
        }
        const confirmation = displayed.clone();
        confirmation.payments[0].status = PaymentStatus.Succeeded;
        confirmation.updatePricePaid();
        confirmation.payments[0].updatedAt = new Date(timestamp);
        reversal.payments[0].updatedAt = new Date(timestamp);
        const serverOrder = reversal.clone();

        let startSecond!: () => void;
        const firstRead = new Promise<void>((resolve) => {
            startSecond = resolve;
        });
        let releaseFirst!: () => void;
        const secondRead = new Promise<void>((resolve) => {
            releaseFirst = resolve;
        });
        let releaseLast!: () => void;
        const firstSaved = new Promise<void>((resolve) => {
            releaseLast = resolve;
        });
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            startSecond();
            await (reversalFirst ? firstSaved : secondRead);
            await onResultsReceived([confirmation]);
        });
        vi.spyOn(second.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            releaseFirst();
            if (!reversalFirst) {
                await firstSaved;
            }
            await onResultsReceived([reversal]);
        });
        const last = reversalFirst ? manager : second;
        const fetched: PrivateOrder[] = [];
        last.orders.eventBus.addListener(fetched, 'fetched', (orders) => {
            fetched.push(...orders);
        });
        onTestFinished(() => last.orders.eventBus.removeListener(fetched));
        const verify = vi.spyOn(last.orders.apiClient, 'getById');
        if (fails) {
            verify.mockRejectedValueOnce(new Error('Verification failed'));
        } else {
            verify.mockResolvedValueOnce(serverOrder);
        }
        try {
            expect(await second.database.get()).not.toBe(await manager.database.get());
            const first = manager.orders.fetchAllUpdated();
            await firstRead;
            const next = second.orders.fetchAllUpdated();
            await (reversalFirst ? next : first);
            releaseLast();
            const remaining = reversalFirst ? first : next;
            if (fails) {
                await expect(remaining).rejects.toThrow('Verification failed');
                expect(fetched).toEqual([]);
                expect(last.orders.apiClient.state.syncCursor).toBeNull();
                await expect(second.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
                const raw: unknown = await second.database.getItemFromStore({ storeName: OrdersStore.storeName, id: displayed.id });
                expect(raw).toMatchObject({
                    indexes: { openBalance: reversalFirst ? 100 : 0 },
                    value: { balanceItems: [{ payments: [{ payment: { status: reversalFirst ? PaymentStatus.Created : PaymentStatus.Succeeded } }] }] },
                });
            } else {
                await remaining;
                expect(fetched.map(order => order.openBalance)).toEqual([100]);
                const stored = (await second.orders.get(displayed.id))!;
                expect(stored.openBalance).toBe(100);
                expect(stored.payments[0].status).toBe(PaymentStatus.Created);
            }
            expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, last.syncSignal);
        } finally {
            releaseLast();
            second.database.close();
        }
    });

    it.each([
        { change: 'method', newFirst: false },
        { change: 'method', newFirst: true },
        { change: 'refundedAmount', newFirst: false },
        { change: 'none', newFirst: true },
    ])('verifies same-second payment details across syncs (change: $change, new version saved first: $newFirst)', async ({ change, newFirst }) => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const original = displayed.clone();
        original.payments[0].status = PaymentStatus.Succeeded;
        original.payments[0].method = PaymentMethod.Transfer;
        original.updatePricePaid();
        const latest = original.clone();
        if (change === 'method') {
            latest.payments[0].method = PaymentMethod.PointOfSale;
        } else if (change === 'refundedAmount') {
            latest.payments[0].refundedAmount = 50;
        }
        const expected = latest.payments[0].clone();
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(latest.clone());
        vi.spyOn(second.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([newFirst ? latest : original]);
        });
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await second.orders.fetchAllUpdated();
            await onResultsReceived([newFirst ? original : latest]);
        });
        const fetched: PrivateOrder[] = [];
        manager.orders.eventBus.addListener(fetched, 'fetched', (orders) => {
            fetched.push(...orders);
        });
        try {
            await manager.orders.fetchAllUpdated();
            expect(fetched.map(order => order.payments[0])).toEqual([expected]);
            expect((await store.get(displayed.id))!.payments[0]).toEqual(expected);
            expect(verify).toHaveBeenCalledTimes(change === 'none' ? 0 : 1);
        } finally {
            manager.orders.eventBus.removeListener(fetched);
            second.database.close();
        }
    });

    it.each([false, true])('keeps unverified orders blocked after an interrupted verification GET (closed: %s)', async (closed) => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const other = displayed.clone();
        other.id = 'b';
        other.payments[0].id = 'other';
        const unpaid = [displayed, other];
        if (closed) {
            // The final order belongs to a batch that never starts.
            for (let i = 2; i < 26; i++) {
                const order = displayed.clone();
                order.id = 'extra-' + i;
                order.payments[0].id = 'payment-' + i;
                unpaid.push(order);
            }
        }
        const paid = unpaid.map((order) => {
            const copy = order.clone();
            copy.payments[0].status = PaymentStatus.Succeeded;
            copy.updatePricePaid();
            return copy;
        });
        vi.spyOn(second.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived(paid);
        });
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await second.orders.fetchAllUpdated();
            await onResultsReceived(unpaid);
        });
        const invalidated = vi.fn();
        manager.orders.eventBus.addListener(invalidated, 'invalidated', invalidated);
        const verify = vi.spyOn(manager.orders.apiClient, 'getByIds').mockImplementationOnce(async () => {
            if (closed) {
                manager.closeDatabase();
            }
            throw new Error('Verification failed');
        });
        try {
            if (closed) {
                const reader = new OrdersStore({ database: second.database });
                vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(new Map());
                for (const order of unpaid) {
                    expect(await reader.paymentInvalidation(order.id)).toBeFalsy();
                }
                await expect(manager.orders.fetchAllUpdated({ signal: manager.syncSignal })).rejects.toMatchObject({ name: 'AbortError' });
                expect(invalidated).not.toHaveBeenCalled();
                expect(verify).toHaveBeenCalledOnce();
                for (const order of unpaid) {
                    expect(await reader.paymentInvalidation(order.id)).toBeTruthy();
                    await expect(reader.get(order.id)).rejects.toMatchObject({ code: 'loading_failed' });
                }
                return;
            }
            await expect(manager.orders.fetchAllUpdated()).rejects.toThrow('Verification failed');
            expect(verify).toHaveBeenCalledOnce();
            expect(invalidated).toHaveBeenCalledOnce();
            expect(verify.mock.calls[0][0].slice().sort()).toEqual([displayed.id, other.id]);
            for (const order of unpaid) {
                await expect(store.get(order.id)).rejects.toMatchObject({ code: 'loading_failed' });
            }
            expect(manager.orders.apiClient.state.syncCursor).toBeNull();
        } finally {
            manager.orders.eventBus.removeListener(invalidated);
            second.database.close();
            for (const order of unpaid) {
                await Storage.keyValue.removeItem(`${manager.database.databaseName}:payment-refresh:${order.id}`);
            }
        }
    });

    it.each(['reversal', 'newer payment', 'newer order', 'same-second order', 'another conflict', 'failed retry'])('checks an overlapping verification GET before publishing a payment (%s)', async (outcome) => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const statusChanged = outcome === 'newer order' || outcome === 'same-second order';
        const paid = displayed.clone();
        paid.payments[0].status = PaymentStatus.Succeeded;
        paid.updatePricePaid();
        vi.spyOn(second.orders.apiClient, 'getById').mockImplementation(async () => paid.clone());
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await second.orders.fetchById(displayed.id);
            await onResultsReceived([displayed.clone()]);
        });
        const verify = vi.spyOn(manager.orders.apiClient, 'getById');
        verify.mockImplementation(async () => {
            if (statusChanged) {
                if (verify.mock.calls.length > 1) {
                    return paid.clone();
                }
                const earlier = paid.clone();
                paid.status = OrderStatus.Prepared;
                if (outcome === 'newer order') {
                    paid.updatedAt = new Date(earlier.updatedAt.getTime() + 1000);
                }
                await second.orders.fetchById(displayed.id);
                return earlier;
            }
            if (verify.mock.calls.length === 1 || outcome === 'another conflict') {
                if (outcome === 'newer payment') {
                    paid.payments[0].updatedAt = new Date(2000);
                }
                await second.orders.fetchById(displayed.id);
            } else if (outcome === 'failed retry') {
                throw new Error('Verification failed');
            }
            return displayed.clone();
        });
        const fetched: PrivateOrder[] = [];
        manager.orders.eventBus.addListener(fetched, 'fetched', (orders) => {
            fetched.push(...orders);
        });
        try {
            const sync = manager.orders.fetchAllUpdated();
            if (outcome === 'another conflict' || outcome === 'failed retry') {
                if (outcome === 'failed retry') {
                    await expect(sync).rejects.toThrow('Verification failed');
                } else {
                    await expect(sync).rejects.toMatchObject({ code: 'loading_failed' });
                }
                expect(fetched).toEqual([]);
                expect(manager.orders.apiClient.state.syncCursor).toBeNull();
                expect(await store.paymentInvalidation(displayed.id)).toBeTruthy();
                await expect(second.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
            } else {
                await sync;
                const balance = outcome === 'reversal' ? 100 : 0;
                expect(fetched.map(order => order.openBalance)).toEqual([balance]);
                const stored = (await store.get(displayed.id))!;
                expect(stored.openBalance).toBe(balance);
                if (statusChanged) {
                    expect(stored.status).toBe(OrderStatus.Prepared);
                    expect(stored.updatedAt).toEqual(paid.updatedAt);
                    expect(fetched[0].status).toBe(OrderStatus.Prepared);
                }
            }
            expect(verify).toHaveBeenCalledTimes(outcome === 'newer payment' || outcome === 'newer order' ? 1 : 2);
        } finally {
            manager.orders.eventBus.removeListener(fetched);
            second.database.close();
        }
    });

    it.each(['delete', 'sync'])('does not restore an order deleted during a payment verification GET (%s)', async (method) => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const paid = displayed.clone();
        paid.payments[0].status = PaymentStatus.Succeeded;
        paid.updatePricePaid();
        const deleted = paid.clone();
        deleted.status = OrderStatus.Deleted;
        vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(paid);
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await second.orders.fetchById(displayed.id);
            await onResultsReceived([displayed.clone()]);
        });
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            if (method === 'delete') {
                await second.orders.deleteFromDatabase([deleted]);
            } else {
                vi.spyOn(second.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
                    await onResultsReceived([deleted]);
                });
                await second.orders.fetchAllUpdated();
            }
            return paid.clone();
        });
        const fetched = vi.fn();
        manager.orders.eventBus.addListener(fetched, 'fetched', fetched);
        try {
            await manager.orders.fetchAllUpdated();
            expect(verify).toHaveBeenCalledOnce();
            expect(await store.get(displayed.id)).toBeUndefined();
            expect(fetched).not.toHaveBeenCalled();
        } finally {
            manager.orders.eventBus.removeListener(fetched);
            second.database.close();
        }
    });

    it.each([false, true])('verifies a missing payment in an overlapping sync (another payment present: %s)', async (other) => {
        const { manager, store, displayed, payment } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const earlier = displayed.clone();
        earlier.balanceItems[0].payments = [];
        if (other) {
            earlier.balanceItems[0].payments.push(BalanceItemPaymentWithPrivatePayment.create({
                price: 100, payment: PrivatePayment.create({ ...payment, id: 'other' }),
            }));
        }
        await store.putAll([earlier]);
        const latest = earlier.clone();
        latest.balanceItems[0].payments.push(BalanceItemPaymentWithPrivatePayment.create({
            price: 100, payment: PrivatePayment.create({ ...payment, status: PaymentStatus.Succeeded }),
        }));
        latest.updatePricePaid();
        vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(latest.clone());
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(latest.clone());
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await second.orders.fetchById(displayed.id);
            await onResultsReceived([earlier.clone()]);
        });
        try {
            await manager.orders.fetchAllUpdated();
            const stored = (await store.get(displayed.id))!;
            expect(stored.openBalance).toBe(0);
            expect(stored.payments.map(p => p.id)).toEqual(latest.payments.map(p => p.id));
            expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
            // A later, non-overlapping response can legitimately remove the payment.
            verify.mockResolvedValueOnce(earlier.clone());
            expect((await manager.orders.fetchById(displayed.id))!.openBalance).toBe(100);
            expect(verify).toHaveBeenCalledTimes(2);
        } finally {
            second.database.close();
        }
    });

    it('does not restore a rejected refund from an overlapping same-second sync', async () => {
        const { manager, store, displayed, payment } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const latest = displayed.clone();
        latest.payments[0].status = PaymentStatus.Succeeded;
        latest.updatePricePaid();
        const earlier = latest.clone();
        earlier.balanceItems[0].payments.push(BalanceItemPaymentWithPrivatePayment.create({
            price: -100,
            payment: PrivatePayment.create({
                ...payment, id: 'refund', type: PaymentType.Refund, status: PaymentStatus.Pending,
                price: -100, reversingPaymentId: payment.id,
            }),
        }));
        await store.putAll([earlier]);
        vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(latest.clone());
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(latest.clone());
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await second.orders.fetchById(displayed.id);
            expect((await store.get(displayed.id))!.balanceItems[0].hasPendingPayment).toBe(false);
            await onResultsReceived([earlier]);
        });
        try {
            await manager.orders.fetchAllUpdated();
            const stored = (await store.get(displayed.id))!;
            expect(stored.payments.map(p => p.id)).toEqual([payment.id]);
            expect(stored.balanceItems[0].hasPendingPayment).toBe(false);
            expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        } finally {
            second.database.close();
        }
    });

    it.each(['browser', 'no enumeration', 'denied enumeration'])('avoids reading absent payment markers during sync and statistics when keys are available (%s)', async (mode) => {
        const { manager, displayed } = await usePaymentSelection(false);
        const orders = Array.from({ length: 100 }, (_, i) => PrivateOrder.create({
            id: 'clean-' + i, number: i + 2, webshopId: displayed.webshopId,
        }));
        const prefix = manager.database.databaseName + ':payment-refresh:';
        await Storage.keyValue.setItem(prefix + displayed.id, crypto.randomUUID());
        const storage = Storage.keyValue;
        if (mode === 'no enumeration') {
            Storage.keyValue = {
                getItem: key => storage.getItem(key),
                setItem: (key, value) => storage.setItem(key, value),
                removeItem: key => storage.removeItem(key),
            };
        } else if (mode === 'denied enumeration') {
            const keys = vi.spyOn(storage, 'keysWithPrefix').mockImplementation(() => {
                throw new DOMException('Denied', 'SecurityError');
            });
            onTestFinished(() => keys.mockRestore());
        }
        const reads = vi.spyOn(Storage.keyValue, 'getItem');
        onTestFinished(() => {
            reads.mockRestore();
            Storage.keyValue = storage;
        });
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(displayed.clone());
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([displayed.clone(), ...orders.slice(0, 50)]);
            await onResultsReceived(orders.slice(50));
        });
        await manager.orders.fetchAllUpdated();
        expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        function checkReads(source: string) {
            const absent = reads.mock.calls.filter(([key]) => key.startsWith(prefix + 'clean-'));
            if (mode === 'browser') {
                expect.soft(absent, source).toHaveLength(0);
            } else {
                expect.soft(absent.length, source).toBeGreaterThanOrEqual(orders.length);
            }
            reads.mockClear();
        }
        checkReads('sync');
        const callback = vi.fn();
        await manager.orders.stream({ callback });
        expect(callback).toHaveBeenCalledTimes(orders.length + 1);
        checkReads('statistics');
        expect(await manager.orders.getAllRaw()).toHaveLength(orders.length + 1);
        checkReads('all orders');
    });

    it('checks a changed time slot when two tabs sync the same second', async () => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const fresh = displayed.clone();
        fresh.data.timeSlot = WebshopTimeSlot.create({ date: new Date(2026, 11, 21), startTime: 480, endTime: 540 });
        vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValue(fresh.clone());
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValue(fresh.clone());
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await second.orders.fetchById(displayed.id);
            await onResultsReceived([displayed.clone()]);
        });
        try {
            await manager.orders.fetchAllUpdated();
            expect((await store.get(displayed.id))?.data.timeSlot?.startTime).toBe(480);
            expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        } finally {
            second.database.close();
        }
    });

    it('does not restore an order deleted between full sync pages after clearing a newer revision', async () => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const fresh = displayed.clone();
        fresh.updatedAt = new Date(3000);
        const deleted = fresh.clone();
        deleted.status = OrderStatus.Deleted;
        vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(fresh);
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await second.orders.fetchById(displayed.id);
            await onResultsReceived([PrivateOrder.create({ id: 'first', number: 2, webshopId: displayed.webshopId })]);
            await second.orders.deleteFromDatabase([deleted]);
            expect(await store.get(displayed.id)).toBeUndefined();
            await onResultsReceived([displayed.clone()]);
        });
        try {
            await manager.orders.fetchAllUpdated({ isFetchAll: true });
            expect(await store.get(displayed.id)).toBeUndefined();
        } finally {
            second.database.close();
        }
    });

    it.each([false, true])('preserves a newer cancellation across a full sync without a local PATCH (later page: %s)', async (laterPage) => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const earlier = displayed.clone();
        earlier.payments[0].status = PaymentStatus.Succeeded;
        earlier.updatedAt = new Date(1000);
        earlier.updatePricePaid();
        displayed.updatedAt = new Date(3000);
        displayed.status = OrderStatus.Canceled;
        displayed.payments[0].updatedAt = new Date(3000);
        if (laterPage) {
            // The overlapping write is also beyond the first batch of stored records.
            await store.putAll(Array.from({ length: 100 }, (_, i) => PrivateOrder.create({ id: String(i), number: i + 10, webshopId: displayed.webshopId })));
        }
        await store.putAll([earlier]);
        vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(displayed.clone());
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(displayed.clone());
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await second.orders.fetchById(displayed.id);
            expect((await store.get(displayed.id))!.status).toBe(OrderStatus.Canceled);
            if (laterPage) {
                await onResultsReceived([PrivateOrder.create({ id: 'first', number: 2, webshopId: displayed.webshopId })]);
            }
            await onResultsReceived([earlier]);
        });
        try {
            await manager.orders.fetchAllUpdated({ isFetchAll: true });
            const stored = (await second.orders.get(displayed.id))!;
            expect(stored.payments[0].status).toBe(PaymentStatus.Created);
            expect(stored.status).toBe(OrderStatus.Canceled);
            expect(stored.updatedAt).toEqual(displayed.updatedAt);
            expect(verify).not.toHaveBeenCalled();
        } finally {
            second.database.close();
        }
    });

    it.each([false, true])('preserves a remote same-second reversal across a full sync without a local PATCH (later page: %s)', async (laterPage) => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const earlier = displayed.clone();
        earlier.payments[0].status = PaymentStatus.Succeeded;
        earlier.updatePricePaid();
        if (laterPage) {
            // The overlapping write is also beyond the first batch of stored records.
            await store.putAll(Array.from({ length: 100 }, (_, i) => PrivateOrder.create({ id: String(i), number: i + 10, webshopId: displayed.webshopId })));
        }
        await store.putAll([earlier]);
        vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(displayed.clone());
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(displayed.clone());
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await second.orders.fetchById(displayed.id);
            expect((await store.get(displayed.id))!.openBalance).toBe(100);
            if (laterPage) {
                await onResultsReceived([PrivateOrder.create({ id: 'first', number: 2, webshopId: displayed.webshopId })]);
            }
            await onResultsReceived([earlier]);
        });
        try {
            await manager.orders.fetchAllUpdated({ isFetchAll: true });
            const stored = (await second.orders.get(displayed.id))!;
            expect(stored.openBalance).toBe(100);
            expect(stored.payments[0].status).toBe(PaymentStatus.Created);
            expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        } finally {
            second.database.close();
        }
    });

    it.each([
        { otherConnection: false, writeFails: false },
        { otherConnection: true, writeFails: false },
        { otherConnection: false, writeFails: true },
        { otherConnection: true, writeFails: true },
    ])('only publishes reliable orders after a payment between sync pages (other connection: $otherConnection, write fails: $writeFails)', async ({ otherConnection, writeFails }) => {
        const { manager, displayed, store, payment, request, paid, selection } = await usePaymentSelection(true);
        const syncing = otherConnection ? new WebshopManager({} as SessionContext, manager.preview) : manager;
        if (otherConnection) {
            // Separate tabs only share the persistent invalidation marker.
            vi.spyOn(syncing.database, 'unsavedPayments', 'get').mockReturnValue(new Map());
        }
        const firstPage = [
            displayed.clone(),
            ...Array.from({ length: 99 }, (_, i) => PrivateOrder.create({
                id: String(i), number: i + 2, webshopId: displayed.webshopId, updatedAt: displayed.updatedAt,
            })),
        ];
        const secondPage = PrivateOrder.create({ id: 'b', number: 101, webshopId: displayed.webshopId });
        const events: PrivateOrder[][] = [];
        syncing.orders.eventBus.addListener(events, 'fetched', (orders) => {
            events.push(orders);
        });
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
        vi.spyOn(syncing.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived(firstPage);
            // The first page is stored in parallel with fetching the next one.
            await expect.poll(() => syncing.orders.apiClient.state.syncCursor?.itemUpdatedAt).toEqual(displayed.updatedAt);
            if (writeFails) {
                const write = vi.spyOn(OrdersStore.prototype, 'putAll')
                    .mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
                onTestFinished(() => write.mockRestore());
            }
            await paid.handle(selection(true));
            await onResultsReceived([secondPage]);
        });
        try {
            await syncing.orders.fetchAllUpdated();
            expect(request).toHaveBeenCalledOnce();
            const published = events.at(-1)!;
            if (writeFails) {
                expect(displayed.openBalance).toBe(0);
                expect(await store.paymentInvalidation(displayed.id)).toBeTruthy();
                await expect(syncing.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
                expect(events).toHaveLength(1);
                expect(published.map(order => order.id)).toEqual([...firstPage.slice(1).map(order => order.id), secondPage.id]);
                return;
            }
            expect(published.map(order => order.id)).toEqual([...firstPage.map(order => order.id), secondPage.id]);
            for (const order of [(await store.get(displayed.id))!, published[0]]) {
                expect(order.payments[0].status).toBe(PaymentStatus.Succeeded);
                expect(order.openBalance).toBe(0);
            }
        } finally {
            syncing.orders.eventBus.removeListener(events);
            if (otherConnection) {
                syncing.database.close();
            }
        }
    });

    it('publishes only the deletion when a verified order is deleted on a later sync page', async () => {
        const { manager, store, displayed, request, payment, paid, selection } = await usePaymentSelection(true);
        const earlier = displayed.clone();
        const deleted = earlier.clone();
        deleted.status = OrderStatus.Deleted;
        deleted.updatedAt = new Date(earlier.updatedAt.getTime() + 1000);
        const fetched: PrivateOrder[] = [];
        const removed: PrivateOrder[] = [];
        manager.orders.eventBus.addListener(fetched, 'fetched', (orders) => {
            fetched.push(...orders);
        });
        manager.orders.eventBus.addListener(removed, 'deleted', (orders) => {
            removed.push(...orders);
        });
        onTestFinished(() => {
            manager.orders.eventBus.removeListener(fetched);
            manager.orders.eventBus.removeListener(removed);
        });
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementation(async () => displayed.clone());
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await paid.handle(selection(true));
            fetched.length = 0;
            await onResultsReceived([earlier]);
            await onResultsReceived([deleted]);
        });
        await manager.orders.fetchAllUpdated();
        expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        expect(await store.get(displayed.id)).toBeUndefined();
        expect(manager.orders.apiClient.state.syncCursor?.itemUpdatedAt).toEqual(deleted.updatedAt);
        expect(fetched.map(order => order.id)).toEqual([]);
        expect(removed).toEqual([deleted]);
    });

    it.each([PaymentStatus.Created, PaymentStatus.Succeeded])('verifies a same-second payment on a later sync page after a PATCH in another store (server: %s)', async (status) => {
        const { manager, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const reversal = displayed.clone();
        const firstPage = PrivateOrder.create({ id: 'first', number: 2, webshopId: displayed.webshopId });
        const serverOrder = reversal.clone();
        serverOrder.payments[0].status = status;
        serverOrder.updatePricePaid();
        const verify = vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(serverOrder);
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
        vi.spyOn(second.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([firstPage]);
            await paid.handle(selection(true));
            expect((await second.orders.get(displayed.id))!.openBalance).toBe(0);
            expect(reversal.payments[0].updatedAt).toEqual(displayed.payments[0].updatedAt);
            await onResultsReceived([reversal]);
        });
        try {
            expect(await second.database.get()).not.toBe(await manager.database.get());
            await second.orders.fetchAllUpdated();
            const stored = (await manager.orders.get(displayed.id))!;
            expect(stored.payments[0].status).toBe(status);
            expect(stored.openBalance).toBe(status === PaymentStatus.Created ? 100 : 0);
            expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, second.syncSignal);
            expect(request).toHaveBeenCalledOnce();
        } finally {
            second.database.close();
        }
    });

    it('keeps a PATCH confirmed between a full sync clear and a stale later page', async () => {
        const { manager, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const stale = displayed.clone();
        const confirmed = displayed.clone();
        confirmed.payments[0].status = PaymentStatus.Succeeded;
        confirmed.updatePricePaid();
        vi.spyOn(manager.orders.apiClient, 'getById').mockImplementation(async () => confirmed.clone());
        vi.spyOn(second.orders.apiClient, 'getById').mockImplementation(async () => confirmed.clone());
        let release!: () => void;
        const pending = new Promise<void>((resolve) => {
            release = resolve;
        });
        let sync!: Promise<void>;
        request.mockImplementationOnce(async () => {
            await new Promise<void>((resolve) => {
                vi.spyOn(second.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
                    await onResultsReceived([PrivateOrder.create({ id: 'first', number: 2, webshopId: displayed.webshopId })]);
                    resolve();
                    await pending;
                    await onResultsReceived([stale]);
                });
                sync = second.orders.fetchAllUpdated({ isFetchAll: true });
            });
            expect(await manager.orders.get(displayed.id)).toBeUndefined();
            return { data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] };
        });
        try {
            await paid.handle(selection(true));
            release();
            await sync;
            expect(request).toHaveBeenCalledOnce();
            expect(displayed.openBalance).toBe(0);
            expect((await second.orders.get(displayed.id))!.openBalance).toBe(0);
        } finally {
            release();
            second.database.close();
        }
    });

    it.each([
        { twice: false, newer: false },
        { twice: true, newer: false },
        { twice: true, newer: true },
    ])('verifies a conflicting bulk payment after a failed write (retry also fails: $twice, newer reversal: $newer)', async ({ twice, newer }) => {
        const { manager, store, displayed, request, paid, selection } = await usePaymentSelection(true);
        const other = displayed.clone();
        other.id = 'b';
        other.number = 2;
        other.payments[0].id = 'other';
        await store.putAll([other]);
        const orders = [displayed, other];
        const confirmed = displayed.clone();
        confirmed.payments[0].status = twice ? PaymentStatus.Created : PaymentStatus.Succeeded;
        if (newer) {
            confirmed.payments[0].updatedAt = new Date(confirmed.payments[0].updatedAt.getTime() + 1000);
        }
        confirmed.updatePricePaid();
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(confirmed);
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([newer ? confirmed.clone() : displayed.clone()]);
        });
        const published: [string, PaymentStatus][] = [];
        GlobalEventBus.addListener(published, 'paymentPatch', (payment: PaymentGeneral) => {
            published.push([payment.id, payment.status]);
        });
        onTestFinished(() => GlobalEventBus.removeListener(published));
        const write = vi.spyOn(OrdersStore.prototype, 'putAll');
        onTestFinished(() => write.mockRestore());
        request.mockImplementationOnce(async () => {
            await manager.orders.fetchAllUpdated();
            write.mockRejectedValueOnce(new Error('Write failed'));
            if (twice) {
                write.mockRejectedValueOnce(new Error('Retry failed'));
            }
            return { data: orders.map(order => PaymentGeneral.create({ ...order.payments[0], status: PaymentStatus.Succeeded })) };
        });

        const selected = selection(true);
        const markedRows = new Map(orders.map(order => [order.id, order]));
        await paid.handle({
            ...selected,
            markedRows,
            getLoadedRows: () => orders,
            filter: new LimitedFilteredRequest({ limit: 2, sort: selected.filter.sort, filter: { id: { $in: [...markedRows.keys()] } } }),
        });
        expect(request).toHaveBeenCalledOnce();
        expect(request.mock.calls[0][0].body.changes).toHaveLength(2);
        if (twice) {
            expect.soft(displayed.openBalance).toBe(100);
            expect.soft(published).toEqual([[displayed.payments[0].id, PaymentStatus.Created]]);
            await expect(store.get(other.id)).rejects.toMatchObject({ code: 'loading_failed' });
            expect((await store.get(displayed.id))!.openBalance).toBe(100);
            const stale = other.clone();
            stale.payments[0].updatedAt = new Date(0);
            vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
                await onResultsReceived([stale]);
            });
            await manager.orders.fetchAllUpdated();
            expect((await store.get(other.id))!.openBalance).toBe(0);
        } else {
            for (const order of orders) {
                expect(order.openBalance).toBe(0);
                expect((await store.get(order.id))!.openBalance).toBe(0);
            }
        }
        expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
    });

    it('skips verification when a sync already confirmed every payment in a bulk PATCH', async () => {
        const { manager, store, displayed, request, paid, selection } = await usePaymentSelection(true);
        const orders = ['a', 'b', 'c'].map((id, index) => {
            const order = displayed.clone();
            order.id = id;
            order.number = index + 1;
            order.payments[0].id = 'payment-' + id;
            return order;
        });
        await store.putAll(orders);
        const synced = orders.map((order) => {
            const copy = order.clone();
            copy.payments[0].status = PaymentStatus.Succeeded;
            copy.updatePricePaid();
            return copy;
        });
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValue(new Error('Unexpected verification'));
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived(synced);
        });
        request.mockImplementationOnce(async () => {
            await manager.orders.fetchAllUpdated();
            return { data: synced.map(order => PaymentGeneral.create(order.payments[0])) };
        });
        const markedRows = new Map(orders.map(order => [order.id, order]));
        const selected = selection(true);
        await paid.handle({
            ...selected,
            markedRows,
            getLoadedRows: () => orders,
            filter: new LimitedFilteredRequest({ limit: 3, sort: selected.filter.sort, filter: { id: { $in: [...markedRows.keys()] } } }),
        });
        expect(request).toHaveBeenCalledOnce();
        expect(request.mock.calls[0][0].body.changes).toHaveLength(orders.length);
        expect(verify).not.toHaveBeenCalled();
        for (const order of orders) {
            expect(order.openBalance).toBe(0);
            expect((await manager.orders.get(order.id))!.openBalance).toBe(0);
            expect(await store.paymentInvalidation(order.id)).toBeNull();
        }
    });

    it.each([
        { syncedAt: 3000, rejected: false },
        { syncedAt: 2000, rejected: false },
        { syncedAt: 3000, rejected: true },
    ])('protects the first payment while its PATCH is pending across two stores (synced at: $syncedAt, rejected: $rejected)', async ({ syncedAt, rejected }) => {
        const { manager, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const oldPage = displayed.clone();
        const reversal = displayed.clone();
        reversal.payments[0].updatedAt = new Date(syncedAt);
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(reversal.clone());
        const otherVerify = vi.spyOn(second.orders.apiClient, 'getById');

        let started!: () => void;
        const patchStarted = new Promise<void>((resolve) => {
            started = resolve;
        });
        let finish!: () => void;
        const response = new Promise<void>((resolve) => {
            finish = resolve;
        });
        request.mockImplementationOnce(async () => {
            started();
            await response;
            if (rejected) {
                throw new Error('PATCH rejected');
            }
            return { data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded, updatedAt: new Date(2000) })] };
        });
        let action: Promise<void> | undefined;
        vi.spyOn(second.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([reversal]);
        });
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            action = paid.handle(selection(true));
            await patchStarted;
            await second.orders.fetchAllUpdated();
            expect((await manager.orders.get(displayed.id))!.payments[0].updatedAt).toEqual(new Date(syncedAt));
            await onResultsReceived([oldPage]);
        });

        try {
            expect(await second.database.get()).not.toBe(await manager.database.get());
            await manager.orders.fetchAllUpdated();
            const pending = (await second.orders.get(displayed.id))!;
            expect(verify).not.toHaveBeenCalled();
            finish();
            await action;
            const stored = (await second.orders.get(displayed.id))!;
            for (const order of [pending, stored, ...(rejected ? [] : [displayed])]) {
                expect(order.payments[0].updatedAt).toEqual(new Date(syncedAt));
                expect(order.payments[0].status).toBe(PaymentStatus.Created);
                expect(order.openBalance).toBe(100);
            }
            expect(request).toHaveBeenCalledOnce();
            expect(verify).toHaveBeenCalledTimes(syncedAt === 2000 && !rejected ? 1 : 0);
            expect(otherVerify).not.toHaveBeenCalled();
        } finally {
            finish();
            await action;
            second.database.close();
        }
    });

    it.each([true, false])('recalculates the balance when a sync already saw the PATCH status but not its paid amount (paying: %s)', async (paying) => {
        const { manager, store, displayed, payment, request, paid, unpaid, selection } = await usePaymentSelection(true);
        displayed.payments[0].status = paying ? PaymentStatus.Created : PaymentStatus.Succeeded;
        displayed.updatePricePaid();
        await store.putAll([displayed]);
        const status = paying ? PaymentStatus.Succeeded : PaymentStatus.Created;
        const updatedAt = new Date(2000);
        const synced = displayed.clone();
        synced.payments[0].status = status;
        synced.payments[0].updatedAt = updatedAt;
        const balances: number[] = [];
        manager.orders.eventBus.addListener(balances, 'fetched', (orders) => {
            balances.push(orders[0].openBalance);
        });
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([synced]);
        });
        request.mockImplementationOnce(async () => {
            await manager.orders.fetchAllUpdated();
            return { data: [PaymentGeneral.create({ ...payment, status, updatedAt })] };
        });

        await (paying ? paid : unpaid).handle(selection(true));
        expect(request).toHaveBeenCalledOnce();
        const expected = paying ? 0 : 100;
        expect.soft(balances.at(-1)).toBe(expected);
        expect.soft((await store.get(displayed.id))!.openBalance).toBe(expected);
        expect(displayed.openBalance).toBe(expected);
    });

    it.each([
        { paying: true, conflict: true },
        { paying: false, conflict: true },
        { paying: true, conflict: false },
        { paying: false, conflict: false },
    ])('only publishes a recalculated balance when both synced payments agree with the PATCH (paying: $paying, conflict: $conflict)', async ({ paying, conflict }) => {
        const { manager, store, displayed, payment, request, paid, unpaid, selection, resultToasts } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        onTestFinished(() => second.database.close());
        const initial = paying ? PaymentStatus.Created : PaymentStatus.Succeeded;
        const target = paying ? PaymentStatus.Succeeded : PaymentStatus.Created;
        displayed.data.administrationFee = 200;
        displayed.payments[0].status = initial;
        displayed.balanceItems[0].payments.push(BalanceItemPaymentWithPrivatePayment.create({
            price: 100, payment: PrivatePayment.create({ ...payment, id: 'other', status: initial }),
        }));
        displayed.updatePricePaid();
        await store.putAll([displayed]);

        // The sync sees the new statuses before the balance item's paid amount changes.
        const synced = displayed.clone();
        synced.payments[0].status = target;
        synced.payments[1].status = conflict ? initial : target;
        vi.spyOn(second.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([synced]);
        });
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValue(new Error('Verification failed'));
        const balances: number[] = [];
        manager.orders.eventBus.addListener(balances, 'fetched', (orders) => {
            balances.push(...orders.map(order => order.openBalance));
        });
        onTestFinished(() => manager.orders.eventBus.removeListener(balances));
        request.mockImplementationOnce(async () => {
            await second.orders.fetchAllUpdated();
            return { data: displayed.payments.map(p => PaymentGeneral.create({ ...p, status: target })) };
        });

        await (paying ? paid : unpaid).handle(selection(true));
        expect(request).toHaveBeenCalledOnce();
        expect(request.mock.calls[0][0].body.changes).toHaveLength(2);
        if (conflict) {
            expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
            expect.soft(balances).toEqual([]);
            const raw = await manager.database.getItemFromStore({ storeName: OrdersStore.storeName, id: displayed.id });
            expect.soft(raw).toMatchObject({ indexes: { openBalance: paying ? 200 : 0 } });
            expect(resultToasts).toMatchObject([{ icon: 'error red' }]);
            await expect(store.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        } else {
            const expected = paying ? 0 : 200;
            expect(verify).not.toHaveBeenCalled();
            expect(balances).toEqual([expected]);
            expect((await store.get(displayed.id))!.openBalance).toBe(expected);
            expect(displayed.openBalance).toBe(expected);
        }
    });

    it.each([false, true])('notifies only the current confirmed payment when verification of another order fails (reversed: %s)', async (reversed) => {
        const { manager, store, displayed, platform, resultToasts } = await usePaymentSelection(true);
        const { builder, request } = paymentActions(manager, platform);
        const other = displayed.clone();
        other.id = 'b';
        other.number = 2;
        other.payments[0].id = 'other';
        await store.putAll([other]);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        onTestFinished(() => second.database.close());
        vi.spyOn(second.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([other.clone()]);
        });
        const fetched: [string, number][] = [];
        manager.orders.eventBus.addListener(fetched, 'fetched', (updated) => {
            for (const order of updated) {
                fetched.push([order.id, order.openBalance]);
            }
        });
        onTestFinished(() => manager.orders.eventBus.removeListener(fetched));
        const confirmed: [string, PaymentStatus][] = [];
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            if (reversed) {
                const reversal = paymentActions(second, platform);
                const stored = (await second.orders.get(displayed.id))!;
                expect(stored.openBalance).toBe(0);
                reversal.request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...stored.payments[0], status: PaymentStatus.Created })] });
                await reversal.builder.markPaid([stored], false);
                confirmed.length = 0;
                resultToasts.length = 0;
            }
            throw new Error('Verification failed');
        });
        GlobalEventBus.addListener(confirmed, 'paymentPatch', (payment: PaymentGeneral) => {
            confirmed.push([payment.id, payment.status]);
        });
        onTestFinished(() => GlobalEventBus.removeListener(confirmed));
        const orders = [displayed, other];
        request.mockImplementationOnce(async () => {
            await second.orders.fetchAllUpdated();
            return { data: orders.map(order => PaymentGeneral.create({ ...order.payments[0], status: PaymentStatus.Succeeded })) };
        });

        await builder.markPaid(orders);
        expect(verify).toHaveBeenCalledExactlyOnceWith(other.id, manager.syncSignal);
        expect((await store.get(displayed.id))!.openBalance).toBe(reversed ? 100 : 0);
        await expect(store.get(other.id)).rejects.toMatchObject({ code: 'loading_failed' });
        expect.soft(fetched).toEqual([[displayed.id, reversed ? 100 : 0]]);
        expect.soft(confirmed).toEqual([['payment', reversed ? PaymentStatus.Created : PaymentStatus.Succeeded]]);
        expect.soft(displayed.openBalance).toBe(reversed ? 100 : 0);
        expect(other.openBalance).toBe(100);
        expect(resultToasts).toMatchObject([{ icon: 'error red' }]);
    });

    it.each([PaymentMethod.Transfer, PaymentMethod.PointOfSale])('verifies a delayed successful PATCH when a same-second sync used a different method (server method: %s)', async (method) => {
        const { manager, displayed, store, payment, request, paid, selection } = await usePaymentSelection(true);
        const synced = displayed.clone();
        synced.payments[0].status = PaymentStatus.Succeeded;
        synced.payments[0].method = PaymentMethod.Transfer;
        synced.updatePricePaid();
        const fresh = synced.clone();
        fresh.payments[0].method = method;
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(fresh);
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([synced]);
        });
        request.mockImplementationOnce(async () => {
            await manager.orders.fetchAllUpdated();
            return { data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] };
        });

        await paid.handle(selection(true));
        expect(request).toHaveBeenCalledOnce();
        expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        for (const order of [displayed, (await store.get(displayed.id))!]) {
            expect(order.payments[0]).toMatchObject({ method, status: PaymentStatus.Succeeded, updatedAt: payment.updatedAt });
            expect(order.openBalance).toBe(0);
        }
    });

    it.each([PaymentStatus.Created, PaymentStatus.Succeeded])('checks a same-second sync before a delayed PATCH response (server status: %s)', async (status) => {
        const { manager, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const synced = displayed.clone();
        const serverOrder = synced.clone();
        serverOrder.payments[0].status = status;
        serverOrder.updatePricePaid();
        const refresh = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(serverOrder);
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            // Both a stale page and a reversal can look exactly like the order before the PATCH.
            await onResultsReceived([synced]);
        });
        request.mockImplementationOnce(async () => {
            await manager.orders.fetchAllUpdated();
            return { data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] };
        });
        await paid.handle(selection(true));
        expect(request).toHaveBeenCalledOnce();
        for (const order of [displayed, (await manager.orders.get(displayed.id))!]) {
            expect(order.payments[0].status).toBe(status);
            expect(order.openBalance).toBe(status === PaymentStatus.Created ? 100 : 0);
        }
        expect(refresh).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
    });

    it.each([
        { method: 'GET', paymentFirst: true },
        { method: 'GET', paymentFirst: false },
        { method: 'PATCH', paymentFirst: true },
        { method: 'PATCH', paymentFirst: false },
    ])('keeps a same-second reversal from an overlapping order $method (payment saved first: $paymentFirst)', async ({ method, paymentFirst }) => {
        const { manager, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const reversal = displayed.clone();
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementation(async () => reversal.clone());
        const read = vi.spyOn(second.orders.apiClient, 'getById').mockImplementation(async () => reversal.clone());
        const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        let started!: () => void;
        const orderStarted = new Promise<void>((resolve) => {
            started = resolve;
        });
        let action: Promise<void>;
        const respond = async () => {
            started();
            if (paymentFirst) {
                await action;
            }
            return reversal.clone();
        };
        if (method === 'GET') {
            read.mockImplementationOnce(respond);
        } else {
            reversal.status = OrderStatus.Prepared;
            patches.addPatch(PrivateOrder.patch({ id: displayed.id, status: reversal.status }));
            vi.spyOn(second.tickets, 'fetchAllUpdated').mockResolvedValue();
            vi.spyOn(second.orders.apiClient, 'putPatches').mockImplementationOnce(async () => [await respond()]);
        }
        let orderResponse!: Promise<PrivateOrder | undefined>;
        request.mockImplementationOnce(async () => {
            orderResponse = method === 'GET'
                ? second.orders.fetchById(displayed.id)
                : second.orders.putPatches(patches).then(orders => orders[0]);
            await (paymentFirst ? orderStarted : orderResponse);
            return { data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] };
        });
        try {
            expect(await second.database.get()).not.toBe(await manager.database.get());
            action = paid.handle(selection(true));
            await action;
            for (const order of [await orderResponse, await manager.orders.get(displayed.id)]) {
                expect(order!.payments[0].status).toBe(PaymentStatus.Created);
                expect(order!.openBalance).toBe(100);
                expect(order!.status).toBe(reversal.status);
            }
            expect(request).toHaveBeenCalledOnce();
            expect(verify).toHaveBeenCalledTimes(paymentFirst ? 0 : 1);
            expect(read).toHaveBeenCalledTimes((method === 'GET' ? 1 : 0) + (paymentFirst ? 1 : 0));
        } finally {
            second.database.close();
        }
    });

    it.each(['payment', 'status', 'replacement'])('verifies an order PATCH against its original payment marker (%s)', async (conflict) => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        const snapshot = await store.paymentSnapshot();
        const key = manager.database.databaseName + ':payment-refresh:' + displayed.id;
        await Storage.keyValue.setItem(key, crypto.randomUUID());
        const replacement = crypto.randomUUID();
        const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        patches.addPatch(PrivateOrder.patch({ id: displayed.id, status: OrderStatus.Prepared }));
        const patched = displayed.clone();
        patched.status = OrderStatus.Prepared;
        const earlier = displayed.clone();
        if (conflict !== 'status') {
            earlier.status = patched.status;
            earlier.payments[0].status = PaymentStatus.Succeeded;
            earlier.updatePricePaid();
        }
        vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
        vi.spyOn(manager.orders.apiClient, 'putPatches').mockImplementationOnce(async () => {
            await store.putAll([earlier], { snapshot });
            return [patched.clone()];
        });
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            if (conflict === 'replacement') {
                await Storage.keyValue.setItem(key, replacement);
            }
            return patched.clone();
        });
        const invalidated = vi.fn();
        const fetched = vi.fn();
        manager.orders.eventBus.addListener(invalidated, 'invalidated', invalidated);
        manager.orders.eventBus.addListener(fetched, 'fetched', fetched);
        onTestFinished(() => {
            manager.orders.eventBus.removeListener(invalidated);
            manager.orders.eventBus.removeListener(fetched);
        });
        const result = manager.orders.putPatches(patches);
        if (conflict === 'replacement') {
            await expect(result).rejects.toMatchObject({ code: 'loading_failed', orderId: displayed.id });
            expect(invalidated).toHaveBeenCalledOnce();
            expect(fetched).not.toHaveBeenCalled();
            expect(await store.paymentInvalidation(displayed.id)).toBe(replacement);
        } else {
            await expect(result).resolves.toMatchObject([{ id: displayed.id, status: OrderStatus.Prepared }]);
            expect(invalidated).not.toHaveBeenCalled();
            expect(fetched).toHaveBeenCalledOnce();
            expect(await store.paymentInvalidation(displayed.id)).toBeFalsy();
        }
        expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
    });

    it('waits for payment verification when downloading the next page fails', async () => {
        const { manager, displayed } = await usePaymentSelection(true);
        await Storage.keyValue.setItem(manager.database.databaseName + ':payment-refresh:' + displayed.id, crypto.randomUUID());
        let release!: () => void;
        const pending = new Promise<void>(resolve => release = resolve);
        onTestFinished(() => release());
        let started!: () => void;
        const verifying = new Promise<void>(resolve => started = resolve);
        vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            started();
            await pending;
            throw new Error('Verification unavailable');
        });
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([displayed.clone()]);
            await verifying;
            throw new Error('Second page unavailable');
        });
        const invalidated = vi.fn();
        manager.orders.eventBus.addListener(invalidated, 'invalidated', invalidated);
        onTestFinished(() => manager.orders.eventBus.removeListener(invalidated));
        const sync = manager.orders.fetchAllUpdated();
        await verifying;
        release();
        await expect(sync).rejects.toThrow('Verification unavailable');
        expect(invalidated).toHaveBeenCalledOnce();
    });

    function abortNextOrderWrite() {
        const put = IDBObjectStore.prototype.put;
        const write = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
            const request = put.call(this, value, key);
            if (this.name === OrdersStore.storeName) {
                this.transaction.abort();
                write.mockRestore();
            }
            return request;
        });
        onTestFinished(() => write.mockRestore());
    }

    it.each(['all', 'selected', 'excluded', 'extra filter', 'list', 'count', 'ungrouped'])('avoids creating an order twice when storage and verification fail after a successful creation and exports it before sync (%s)', async (mode) => {
        const { manager, displayed, selection, fetcher } = await usePaymentSelection(true);
        const draft = displayed.clone();
        draft.id = crypto.randomUUID();
        const key = manager.database.databaseName + ':payment-refresh:' + draft.id;
        onTestFinished(async () => {
            await Storage.keyValue.removeItem(key);
            await Storage.keyValue.removeItem(key + ':recovered');
        });
        const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        patches.addPut(draft);
        const created = draft.clone();
        created.number = 17;
        vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
        const submit = vi.spyOn(manager.orders.apiClient, 'putPatches').mockImplementation(async () => {
            abortNextOrderWrite();
            return [created.clone()];
        });
        const read = vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValue(new Error('Verification unavailable'));
        const invalidated = vi.fn();
        manager.orders.eventBus.addListener(invalidated, 'invalidated', invalidated);
        onTestFinished(() => manager.orders.eventBus.removeListener(invalidated));
        await expect(manager.orders.putPatches(patches)).resolves.toMatchObject([{ id: draft.id, number: 17 }]);
        expect(submit).toHaveBeenCalledOnce();
        expect(read).toHaveBeenCalledExactlyOnceWith(draft.id, manager.syncSignal);
        expect(invalidated).toHaveBeenCalledOnce();
        read.mockClear().mockResolvedValueOnce(created.clone());
        if (mode === 'list' || mode === 'count' || mode === 'ungrouped') {
            if (mode === 'count') {
                expect(await fetcher.fetchCount(new CountFilteredRequest({}))).toBe(2);
            } else {
                const page = await fetcher.fetch(new LimitedFilteredRequest({ sort: selection(mode !== 'ungrouped').filter.sort, limit: 10 }));
                expect(page.results.map(order => order.id)).toEqual([displayed.id, created.id]);
            }
            expect(read).toHaveBeenCalledExactlyOnceWith(created.id, manager.syncSignal);
            return;
        }
        let filter: StamhoofdFilter = null;
        if (mode === 'selected') {
            filter = { id: { $in: [created.id] } };
        } else if (mode === 'excluded') {
            filter = { $not: { id: { $in: [created.id] } } };
        } else if (mode === 'extra filter') {
            filter = { amountToPay: { $gt: 0 } };
        }
        const action = new InMemoryTableAction<PrivateOrderWithTickets>({ handler: vi.fn() });
        const exported = await action.fetchAll(new LimitedFilteredRequest({ sort: selection(true).filter.sort, limit: 1, filter }), fetcher);
        expect(exported.map(item => item.id)).toEqual(mode === 'excluded' ? [displayed.id] : mode === 'selected' ? [created.id] : [displayed.id, created.id]);
        expect(read).toHaveBeenCalledTimes(mode === 'excluded' ? 0 : 1);
    });

    it.each(['complete', 'incomplete', 'offline'])('verifies an aborted order batch with a bounded number of requests (%s)', async (response) => {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const orders = Array.from({ length: 100 }, (_, i) => PrivateOrder.create({
            id: crypto.randomUUID(), webshopId: preview.id, number: i + 1, status: OrderStatus.Prepared,
        }));
        const missing = new Set<string>();
        const request = vi.fn(async ({ query }: { query: LimitedFilteredRequest }) => {
            const filter = query.filter as { id: string | { $in: string[] } };
            const ids = typeof filter.id === 'string' ? [filter.id] : filter.id.$in;
            const results = orders.filter(order => ids.includes(order.id)).reverse();
            if (response !== 'complete' && !missing.size) {
                for (const id of ids) {
                    missing.add(id);
                }
                if (response === 'offline') {
                    throw new Error('Verification failed');
                }
                results.pop();
            }
            return { data: { results, next: null } };
        });
        const manager = new WebshopManager({ authenticatedServer: { request } } as unknown as SessionContext, preview);
        onTestFinished(async () => {
            await manager.database.delete();
            for (const { id } of orders) {
                const key = manager.database.databaseName + ':payment-refresh:' + id;
                await Storage.keyValue.removeItem(key);
                await Storage.keyValue.removeItem(key + ':recovered');
            }
        });
        vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
        vi.spyOn(manager.orders.apiClient, 'putPatches').mockImplementationOnce(async () => {
            abortNextOrderWrite();
            return orders.map(order => order.clone());
        });
        const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        for (const order of orders) {
            patches.addPatch(PrivateOrder.patch({ id: order.id, status: order.status }));
        }
        const result = manager.orders.putPatches(patches);
        if (response !== 'complete') {
            if (response === 'offline') {
                await expect(result).rejects.toThrow('Verification failed');
            } else {
                await expect(result).rejects.toMatchObject({ code: 'loading_failed' });
            }
            expect(missing.size).toBeLessThan(orders.length);
        } else {
            expect((await result).map(order => order.id)).toEqual(orders.map(order => order.id));
        }
        expect(request.mock.calls.length).toBeLessThanOrEqual(4);
        expect(request.mock.calls.length).toBeGreaterThan(0);
        const store = new OrdersStore({ database: manager.database });
        for (const order of orders) {
            if (missing.has(order.id)) {
                expect(await store.paymentInvalidation(order.id)).toBeTruthy();
            } else {
                expect((await store.get(order.id))?.status).toBe(OrderStatus.Prepared);
            }
        }
    });

    it.each(['invalidate a', 'invalidate b', 'update b', 'aborted transaction', 'delete b'])('checks the order PATCH batch after a concurrent change during verification of a (%s)', async (change) => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        const aborted = change === 'aborted transaction';
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const other = displayed.clone();
        other.id = 'b';
        other.payments[0].id = 'other';
        await store.putAll([other]);
        const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        for (const order of [displayed, other]) {
            order.status = OrderStatus.Prepared;
            patches.addPatch(PrivateOrder.patch({ id: order.id, status: order.status }));
        }
        const paid = displayed.clone();
        paid.payments[0].status = PaymentStatus.Succeeded;
        paid.updatePricePaid();
        const updated = other.clone();
        updated.status = OrderStatus.Completed;
        updated.payments[0].status = PaymentStatus.Succeeded;
        updated.updatePricePaid();
        vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(paid).mockResolvedValueOnce(updated);
        vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
        vi.spyOn(manager.orders.apiClient, 'putPatches').mockImplementationOnce(async () => {
            await second.orders.fetchById(displayed.id);
            if (aborted) {
                abortNextOrderWrite();
            }
            return [displayed.clone(), other.clone()];
        });
        const id = change === 'invalidate a' ? displayed.id : other.id;
        const key = `${manager.database.databaseName}:payment-refresh:${id}`;
        const marker = crypto.randomUUID();
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            if (change === 'delete b') {
                await new OrdersStore({ database: second.database }).delete(other.id);
            } else if (change === 'update b') {
                await second.orders.fetchById(other.id);
            } else {
                await Storage.keyValue.setItem(key, marker);
            }
            return paid.clone();
        });
        const batch = vi.spyOn(manager.orders.apiClient, 'getByIds').mockResolvedValueOnce([other.clone(), paid.clone()]);
        const deleted = vi.fn();
        manager.orders.eventBus.addListener(deleted, 'deleted', deleted);
        const invalidated = vi.fn();
        manager.orders.eventBus.addListener(invalidated, 'invalidated', invalidated);
        const fetched = vi.fn();
        manager.orders.eventBus.addListener(fetched, 'fetched', fetched);
        try {
            const result = manager.orders.putPatches(patches);
            if (change === 'delete b') {
                const orders = await result;
                expect(orders.map(order => order.status)).toEqual([OrderStatus.Prepared, OrderStatus.Deleted]);
                expect(fetched).toHaveBeenCalledExactlyOnceWith([orders[0]], 'fetched');
                expect(deleted).toHaveBeenCalledExactlyOnceWith([orders[1]], 'deleted');
            } else if (change === 'update b' || aborted) {
                const orders = await result;
                expect(fetched).toHaveBeenCalledOnce();
                for (const batch of [orders, fetched.mock.calls[0][0] as PrivateOrder[]]) {
                    expect.soft(batch.map(order => [order.id, order.status, order.openBalance])).toEqual([
                        ['a', OrderStatus.Prepared, 0],
                        ['b', aborted ? OrderStatus.Prepared : OrderStatus.Completed, aborted ? 100 : 0],
                    ]);
                }
                expect((await store.get(other.id))!.status).toBe(aborted ? OrderStatus.Prepared : OrderStatus.Completed);
            } else {
                await expect(result).rejects.toMatchObject({ code: 'loading_failed', orderId: id });
                expect(fetched).not.toHaveBeenCalled();
                expect(await store.paymentInvalidation(id)).toBe(marker);
            }
            expect(invalidated).toHaveBeenCalledTimes(change.startsWith('invalidate') ? 1 : 0);
            expect(verify.mock.calls.map(([id]) => id)).toEqual(aborted ? [] : [displayed.id]);
            expect(batch.mock.calls).toEqual(aborted ? [[[displayed.id, other.id], manager.syncSignal]] : []);
        } finally {
            manager.orders.eventBus.removeListener(deleted);
            manager.orders.eventBus.removeListener(invalidated);
            manager.orders.eventBus.removeListener(fetched);
            second.database.close();
            await Storage.keyValue.removeItem(key);
        }
    });

    it.each([true, false])('checks overlapping failure registrations before publishing a delayed confirmation (locks: %s)', async (locks) => {
        const { manager, displayed, payment, paid, request, selection } = await usePaymentSelection(true);
        if (!locks) {
            withoutWebLocks();
        }
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const remote = new OrdersStore({ database: second.database });
        const pending = new Map(second.database.unsavedPayments);
        vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(pending);
        vi.spyOn(second.database, 'setUnsavedPayments').mockImplementation((id, update) => {
            if (update) {
                pending.set(id, update);
            } else {
                pending.delete(id);
            }
        });
        const write = vi.spyOn(OrdersStore.prototype, 'putAll').mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
        const invalidate = OrdersStore.prototype.invalidatePayments;
        const register = vi.spyOn(OrdersStore.prototype, 'invalidatePayments').mockImplementationOnce(async function (this: OrdersStore, ids, update) {
            // Both tabs saw a clean store before either published its failure.
            const reversal = PrivatePayment.create({ ...payment, status: PaymentStatus.Created });
            await remote.invalidatePayments(ids, { baseRevision: update.baseRevision, payments: new Map([[payment.id, reversal]]) });
            await invalidate.call(this, ids, update);
        });
        const published: PaymentStatus[] = [];
        GlobalEventBus.addListener(published, 'paymentPatch', (item: PaymentGeneral) => {
            published.push(item.status);
        });
        const refresh = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(displayed.clone());
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
        try {
            await paid.handle(selection(true));
            expect(published).not.toContain(PaymentStatus.Succeeded);
            expect(refresh).toHaveBeenCalledOnce();
            expect(displayed.openBalance).toBe(100);
            expect((await remote.get(displayed.id))?.openBalance).toBe(100);
        } finally {
            register.mockRestore();
            write.mockRestore();
            GlobalEventBus.removeListener(published);
            second.database.close();
        }
    });

    it.each([true, false])('keeps a marker for a newer unpublished change across reload (locks: %s)', async (locks) => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        if (!locks) {
            withoutWebLocks();
        }
        const update = { baseRevision: 0, payments: new Map() };
        await store.invalidatePayments([displayed.id], update);
        const marker = await store.paymentInvalidation(displayed.id);
        expect(marker).toBeTruthy();
        vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            const denied = vi.spyOn(Storage.keyValue, 'setItem').mockRejectedValue(new DOMException('Full', 'QuotaExceededError'));
            try {
                await store.invalidatePayments([displayed.id], update);
            } finally {
                denied.mockRestore();
            }
            return displayed.clone();
        }).mockResolvedValueOnce(displayed.clone());
        await expect(manager.orders.fetchById(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        manager.database.setUnsavedPayments(displayed.id, null);
        expect(await store.paymentInvalidation(displayed.id)).toBe(marker);
        await expect(store.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        await manager.orders.fetchById(displayed.id);
        expect(await store.paymentInvalidation(displayed.id)).toBeNull();
    });

    it('recognises a shared marker after recovery without locks at quota and reload', async () => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        const update = { baseRevision: 0, payments: new Map() };
        const key = manager.database.databaseName + ':payment-refresh:' + displayed.id;
        vi.spyOn(manager.orders.apiClient, 'getById').mockImplementation(async () => displayed.clone());
        await store.invalidatePayments([displayed.id], update);
        await manager.orders.fetchById(displayed.id);
        await store.invalidatePayments([displayed.id], update);
        withoutWebLocks();
        const denied = vi.spyOn(Storage.keyValue, 'setItem').mockRejectedValue(new DOMException('Full', 'QuotaExceededError'));
        try {
            await manager.orders.fetchById(displayed.id);
        } finally {
            denied.mockRestore();
        }
        OrdersStore['recoveredPayments'].delete(key);
        manager.database.setUnsavedPayments(displayed.id, null);
        expect(await store.paymentInvalidation(displayed.id)).toBeNull();
        expect((await store.get(displayed.id))?.id).toBe(displayed.id);
        vi.unstubAllGlobals();
        expect(await store.paymentInvalidation(displayed.id)).toBeNull();
        await store.invalidatePayments([displayed.id], update);
        await expect(store.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
    });

    it.each([true, false])('keeps durable recovery when storage fills after one acknowledgement (locks: %s)', async (locks) => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        if (!locks) {
            withoutWebLocks();
        }
        const key = manager.database.databaseName + ':payment-refresh:' + displayed.id;
        const update = { baseRevision: 0, payments: new Map() };
        const second = new WebshopManager({} as SessionContext, manager.preview);
        vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(new Map());
        const remote = new OrdersStore({ database: second.database });
        const set = Storage.keyValue.setItem.bind(Storage.keyValue);
        let acknowledgements = 0;
        const write = vi.spyOn(Storage.keyValue, 'setItem').mockImplementation(async (name, value) => {
            if (name.endsWith(':recovered') && ++acknowledgements > 1) {
                throw new DOMException('Full', 'QuotaExceededError');
            }
            await set(name, value);
        });
        vi.spyOn(second.orders.apiClient, 'getById').mockImplementation(async () => displayed.clone());
        try {
            for (let i = 0; i < 2; i++) {
                await store.invalidatePayments([displayed.id], update);
                await second.orders.fetchById(displayed.id);
                expect((await store.get(displayed.id))?.id).toBe(displayed.id);
            }
            // Reloading loses every in-memory acknowledgement.
            const active = Storage.keyValue.keysWithPrefix!(key).filter(name => !name.endsWith(':recovered'));
            expect(active).toEqual([]);
            expect((await remote.get(displayed.id))?.id).toBe(displayed.id);
            await store.invalidatePayments([displayed.id], update);
            await expect(remote.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        } finally {
            write.mockRestore();
            second.database.close();
        }
    });

    it('keeps bounded payment storage after repeated recovery without Web Locks', async () => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        withoutWebLocks();
        const key = manager.database.databaseName + ':payment-refresh:' + displayed.id;
        vi.spyOn(manager.orders.apiClient, 'getById').mockImplementation(async () => displayed.clone());
        for (let i = 0; i < 8; i++) {
            await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
            await manager.orders.fetchById(displayed.id);
        }
        expect(Storage.keyValue.keysWithPrefix!(key).length).toBeLessThanOrEqual(1);
    });

    it.each([false, true, 'failed writes', 'both tabs fail'] as const)('checks a same-second reversal when two connections receive PATCH responses in reverse order (GET fails: %s)', async (scenario) => {
        const fails = scenario === true;
        const { manager, displayed, payment, request, paid, unpaid, selection, platform, resultToasts } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const reversal = paymentActions(second, platform);
        const published: PaymentStatus[] = [];
        GlobalEventBus.addListener(published, 'paymentPatch', (item: PaymentGeneral) => {
            published.push(item.status);
        });
        onTestFinished(() => GlobalEventBus.removeListener(published));
        if (scenario === 'failed writes' || scenario === 'both tabs fail') {
            const pending = new Map(second.database.unsavedPayments);
            vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(pending);
            vi.spyOn(second.database, 'setUnsavedPayments').mockImplementation((id, update) => {
                if (update) {
                    pending.set(id, update);
                } else {
                    pending.delete(id);
                }
            });
            const write = vi.spyOn(OrdersStore.prototype, 'putAll')
                .mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
            if (scenario === 'both tabs fail') {
                write.mockRejectedValueOnce(new Error('Delayed write failed')).mockRejectedValueOnce(new Error('Delayed retry failed'));
            }
            onTestFinished(() => write.mockRestore());
        }
        const serverOrder = displayed.clone();
        serverOrder.payments[0].status = PaymentStatus.Succeeded;
        serverOrder.updatePricePaid();
        const refresh = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementation(async () => serverOrder.clone());
        if (fails) {
            refresh.mockRejectedValueOnce(new Error('Verification failed'));
        }
        reversal.request.mockImplementationOnce(async () => {
            serverOrder.payments[0].status = PaymentStatus.Created;
            serverOrder.updatePricePaid();
            return { data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Created })] };
        });
        request.mockImplementationOnce(async () => {
            const row = serverOrder.clone();
            await reversal.builder.markPaid([row], false);
            published.length = 0;
            resultToasts.length = 0;
            return { data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] };
        });
        try {
            expect(await second.database.get()).not.toBe(await manager.database.get());
            await paid.handle(selection(true));
            expect(request).toHaveBeenCalledOnce();
            expect(reversal.request).toHaveBeenCalledOnce();
            expect(published).not.toContain(PaymentStatus.Succeeded);
            expect(refresh).toHaveBeenCalledWith(displayed.id, manager.syncSignal);
            if (fails) {
                expect(resultToasts).toMatchObject([{ icon: 'error red' }]);
                await expect(second.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
                refresh.mockResolvedValueOnce(undefined);
                await expect(unpaid.handle(selection(false))).rejects.toMatchObject({ code: 'loading_failed' });
                expect(request).toHaveBeenCalledOnce();
                await unpaid.handle(selection(false));
                expect(refresh).toHaveBeenCalledTimes(3);
                expect(request).toHaveBeenCalledOnce();
            }
            if (scenario === 'both tabs fail') {
                refresh.mockClear().mockRejectedValue(new Error('Offline'));
                const offline = vi.spyOn(second.orders.apiClient, 'getById').mockRejectedValue(new Error('Offline'));
                for (const tab of [manager, second]) {
                    const local = await tab.orders.get(displayed.id);
                    expect(local?.payments[0].status).toBe(PaymentStatus.Created);
                    expect(local?.openBalance).toBe(100);
                    expect(tab.database.unsavedPayments.has(displayed.id)).toBe(false);
                }
                expect(refresh).not.toHaveBeenCalled();
                expect(offline).not.toHaveBeenCalled();
            }
            for (const order of [displayed, (await manager.orders.get(displayed.id))!]) {
                expect(order.payments[0].status).toBe(PaymentStatus.Created);
                expect(order.openBalance).toBe(100);
            }
        } finally {
            second.database.close();
        }
    });

    it('preserves a synced same-second reversal when another payment is written before the delayed PATCH', async () => {
        const { manager, store, displayed, payment, request, paid, selection, platform } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const other = PrivatePayment.create({ ...payment, id: 'other', status: PaymentStatus.Succeeded });
        displayed.data.administrationFee = 200;
        displayed.balanceItems[0].payments.push(BalanceItemPaymentWithPrivatePayment.create({ price: 100, payment: other }));
        displayed.updatePricePaid();
        await store.putAll([displayed]);
        const reversal = displayed.clone();
        const fresh = displayed.clone();
        fresh.balanceItems[0].payments[1].payment.status = PaymentStatus.Created;
        fresh.updatePricePaid();
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(fresh);
        const undo = paymentActions(second, platform);
        undo.request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...other, status: PaymentStatus.Created })] });
        vi.spyOn(second.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([reversal.clone()]);
        });
        request.mockImplementationOnce(async () => {
            await second.orders.fetchAllUpdated();
            await undo.unpaid.handle({ ...selection(false), markedRows: new Map([[reversal.id, reversal]]), getLoadedRows: () => [reversal] });
            return { data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] };
        });
        try {
            await paid.handle(selection(true));
            expect(undo.request).toHaveBeenCalledOnce();
            const stored = (await store.get(displayed.id))!;
            expect(stored.openBalance).toBe(200);
            expect(stored.payments.map(p => p.status)).toEqual([PaymentStatus.Created, PaymentStatus.Created]);
            expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        } finally {
            second.database.close();
        }
    });

    it.each([PaymentStatus.Created, PaymentStatus.Succeeded])('applies a same-second reversal of another payment on the same order during sync (first status: %s)', async (status) => {
        const { manager, store, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        displayed.data.administrationFee = 200;
        displayed.balanceItems[0].payments.push(BalanceItemPaymentWithPrivatePayment.create({
            price: 100, payment: PrivatePayment.create({ ...payment, id: 'other', status: PaymentStatus.Succeeded }),
        }));
        displayed.updatePricePaid();
        await store.putAll([displayed]);
        const incoming = displayed.clone();
        incoming.balanceItems[0].payments[0].payment.status = status;
        incoming.balanceItems[0].payments[1].payment.status = PaymentStatus.Created;
        incoming.updatePricePaid();
        const fresh = incoming.clone();
        fresh.balanceItems[0].payments[0].payment.status = PaymentStatus.Succeeded;
        fresh.updatePricePaid();
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(fresh);
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await paid.handle(selection(true));
            await onResultsReceived([incoming]);
        });
        await manager.orders.fetchAllUpdated();
        expect(request).toHaveBeenCalledOnce();
        expect(verify).toHaveBeenCalledTimes(status === PaymentStatus.Created ? 1 : 0);
        const stored = (await store.get(displayed.id))!;
        expect(stored.balanceItems[0].payments.map(p => p.payment.status)).toEqual([PaymentStatus.Succeeded, PaymentStatus.Created]);
        expect(stored.openBalance).toBe(100);
    });

    it('requires fresh payment data on a second connection after both local writes failed', async () => {
        const { manager, displayed, payment, request, paid, selection, platform } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const reversal = paymentActions(second, platform);
        const stale = displayed.clone();
        const write = vi.spyOn(OrdersStore.prototype, 'putAll')
            .mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
        onTestFinished(() => write.mockRestore());
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
        try {
            expect(await second.database.get()).not.toBe(await manager.database.get());
            await paid.handle(selection(true));
            expect(displayed.openBalance).toBe(0);
            await expect(second.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
            vi.spyOn(second, 'hasRead', 'get').mockReturnValue(true);
            vi.spyOn(second, 'syncAll').mockResolvedValue();
            const fetcher = useOrdersObjectFetcher(second, {}, flag => flag === 'table-list-view');
            const selected = { fetcher, markedRows: new Map([[stale.id, stale]]), getLoadedRows: () => [stale] };
            const refresh = vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockResolvedValueOnce(displayed.clone());
            await expect(reversal.unpaid.handle({ ...selection(true), ...selected })).rejects.toMatchObject({ code: 'loading_failed' });
            await expect(reversal.unpaid.handle({ ...selection(false), ...selected })).rejects.toMatchObject({ code: 'loading_failed' });
            expect(reversal.request).not.toHaveBeenCalled();
            reversal.request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Created })] });
            await reversal.unpaid.handle({ ...selection(false), ...selected });
            expect(refresh).toHaveBeenCalledWith(displayed.id, second.syncSignal);
            expect(reversal.request).toHaveBeenCalledOnce();
            expect((await manager.orders.get(displayed.id))!.openBalance).toBe(100);
        } finally {
            second.database.close();
        }
    });

    function withoutWebLocks() {
        vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: undefined } }));
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
    }

    it('blocks a delayed confirmation after a newer unsaved reversal when marker storage fails', async () => {
        const { manager, store, displayed, payment } = await usePaymentSelection(true);
        const first = await manager.orders.paymentSnapshot([displayed], [payment.id]);
        const second = await manager.orders.paymentSnapshot([displayed], [payment.id]);
        const write = vi.spyOn(store, 'putAll').mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
        const denied = vi.spyOn(Storage.keyValue, 'setItem').mockRejectedValue(new DOMException('Denied', 'SecurityError'));
        try {
            const reversal = PrivatePayment.create({ ...payment, updatedAt: new Date(3000), status: PaymentStatus.Created });
            await store.updatePayments([displayed.id], new Map([[payment.id, reversal]]), second);
            expect(store.needsPaymentRefresh(displayed.id)).toBe(true);
            const confirmation = PrivatePayment.create({ ...payment, updatedAt: new Date(2000), status: PaymentStatus.Succeeded });
            const { conflicts, changed } = await store.updatePayments([displayed.id], new Map([[payment.id, confirmation]]), first);
            expect(conflicts.has(displayed.id)).toBe(true);
            expect(changed).toHaveLength(0);
            await expect(store.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        } finally {
            denied.mockRestore();
            write.mockRestore();
        }
    });

    it.each([true, false])('registers each failed payment conflict once when storage is nearly full (locks: %s)', async (locks) => {
        const { manager, store, displayed, payment } = await usePaymentSelection(true);
        if (!locks) {
            withoutWebLocks();
        }
        const snapshot = await manager.orders.paymentSnapshot([displayed], [payment.id]);
        await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        const write = vi.spyOn(OrdersStore.prototype, 'putAll').mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
        const set = Storage.keyValue.setItem.bind(Storage.keyValue);
        const publish = vi.spyOn(Storage.keyValue, 'setItem').mockImplementationOnce(set).mockRejectedValue(new DOMException('Full', 'QuotaExceededError'));
        vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValueOnce(new Error('Offline'));
        const paid = displayed.clone();
        paid.payments[0].updatedAt = new Date(2000);
        paid.payments[0].status = PaymentStatus.Succeeded;
        paid.updatePricePaid();
        try {
            const unresolved = await manager.orders.updatePayments([displayed.id], new Map([[payment.id, paid.payments[0]]]), snapshot);
            expect(unresolved.has(displayed.id)).toBe(true);
            expect(publish).toHaveBeenCalledOnce();
        } finally {
            write.mockRestore();
            publish.mockRestore();
        }
        const second = new WebshopManager({} as SessionContext, manager.preview);
        try {
            vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(new Map());
            vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(paid);
            await second.orders.fetchById(displayed.id);
            expect((await store.get(displayed.id))?.openBalance).toBe(0);
        } finally {
            second.database.close();
        }
    });

    it.each([true, false])('accepts a persisted acknowledgement when the pending key survives a reload (locks: %s)', async (locks) => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        withoutWebLocks();
        await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        const token = await store.paymentInvalidation(displayed.id);
        const key = manager.database.databaseName + ':payment-refresh:' + displayed.id + ':pending:' + token;
        await Storage.keyValue.setItem(key + ':recovered', token!);
        manager.database.setUnsavedPayments(displayed.id, null);
        if (locks) {
            vi.unstubAllGlobals();
        }
        expect(await store.paymentInvalidation(displayed.id)).toBeNull();
        expect((await store.get(displayed.id))?.id).toBe(displayed.id);
        await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        expect(await store.paymentInvalidation(displayed.id)).toBeTruthy();
    });

    it.each([true, false])('protects a conflicting payment PATCH during an older recovery (locks: %s)', async (locks) => {
        const { manager, store, displayed, payment } = await usePaymentSelection(true);
        if (!locks) {
            withoutWebLocks();
        }
        const snapshot = await manager.orders.paymentSnapshot([displayed], [payment.id]);
        await store.putAll([displayed.clone()], { snapshot: await store.paymentSnapshot() });
        await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        const before = await store.paymentInvalidation(displayed.id);
        const paid = displayed.clone();
        paid.payments[0].status = PaymentStatus.Succeeded;
        paid.updatePricePaid();
        const read = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            const unresolved = await manager.orders.updatePayments([displayed.id], new Map([[payment.id, paid.payments[0]]]), snapshot);
            expect(unresolved.has(displayed.id)).toBe(true);
            return displayed.clone();
        }).mockRejectedValueOnce(new Error('Verification unavailable')).mockResolvedValueOnce(paid);
        await expect(manager.orders.fetchById(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        expect(read).toHaveBeenCalledTimes(2);
        expect(await store.paymentInvalidation(displayed.id)).not.toBe(before);
        await expect(store.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        expect((await manager.orders.fetchById(displayed.id))?.openBalance).toBe(0);
    });

    it('acknowledges two failed writes when only the first confirmation fits in storage', async () => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        withoutWebLocks();
        for (let i = 0; i < 2; i++) {
            await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        }
        const set = Storage.keyValue.setItem.bind(Storage.keyValue);
        let acknowledgements = 0;
        const write = vi.spyOn(Storage.keyValue, 'setItem').mockImplementation(async (key, value) => {
            if (key.endsWith(':recovered') && ++acknowledgements === 2) {
                throw new DOMException('Full', 'QuotaExceededError');
            }
            await set(key, value);
        });
        onTestFinished(() => write.mockRestore());
        vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(displayed.clone());
        await manager.orders.fetchById(displayed.id);
        expect(acknowledgements).toBe(2);
        expect((await store.get(displayed.id))?.id).toBe(displayed.id);
        await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        expect(await store.paymentInvalidation(displayed.id)).toBeTruthy();
    });

    it('reads pending payments after a reload with Web Locks', async () => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        withoutWebLocks();
        await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        manager.database.setUnsavedPayments(displayed.id, null);
        vi.unstubAllGlobals();
        await expect(store.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(displayed.clone());
        await manager.orders.fetchById(displayed.id);
        expect(await store.paymentMarkerIds()).toEqual(new Set());
        expect((await store.get(displayed.id))?.id).toBe(displayed.id);
    });

    it('does not acknowledge a failed status change during recovery of an older payment', async () => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        const key = manager.database.databaseName + ':payment-refresh:' + displayed.id;
        await Storage.keyValue.setItem(key, crypto.randomUUID());
        const second = new WebshopManager({} as SessionContext, manager.preview);
        const pending = new Map(second.database.unsavedPayments);
        vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(pending);
        vi.spyOn(second.database, 'setUnsavedPayments').mockImplementation((id, update) => {
            if (update) {
                pending.set(id, update);
            } else {
                pending.delete(id);
            }
        });
        const completed = displayed.clone();
        completed.status = OrderStatus.Completed;
        const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        patches.addPatch(PrivateOrder.patch({ id: displayed.id, status: completed.status }));
        vi.spyOn(second.tickets, 'fetchAllUpdated').mockResolvedValue();
        vi.spyOn(second.orders.apiClient, 'putPatches').mockImplementationOnce(async () => {
            abortNextOrderWrite();
            return [completed.clone()];
        });
        vi.spyOn(second.orders.apiClient, 'getById').mockRejectedValueOnce(new Error('Verification offline'));
        vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            await expect(second.orders.putPatches(patches)).rejects.toThrow('Verification offline');
            return displayed.clone();
        }).mockResolvedValueOnce(completed.clone());
        try {
            await expect(manager.orders.fetchById(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
            await expect(store.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
            await manager.orders.fetchById(displayed.id);
            expect((await second.orders.get(displayed.id))?.status).toBe(OrderStatus.Completed);
        } finally {
            second.database.close();
        }
    });

    it.each([false, true])('keeps an unrelated pending payment after another PATCH (second write fails: %s)', async (bothFail) => {
        const { manager, displayed, store, payment } = await usePaymentSelection(true);
        const other = PrivatePayment.create({ ...payment, id: 'other' });
        displayed.data.administrationFee = 200;
        displayed.balanceItems[0].payments.push(BalanceItemPaymentWithPrivatePayment.create({ price: 100, payment: other }));
        displayed.updatePricePaid();
        await store.putAll([displayed]);
        const ids = [displayed.id];
        const first = await manager.orders.paymentSnapshot([displayed], [payment.id]);
        const second = await manager.orders.paymentSnapshot([displayed], [other.id]);
        const sync = await store.paymentSnapshot();
        const stale = displayed.clone();
        const denied = vi.spyOn(Storage.keyValue, 'setItem').mockRejectedValue(new DOMException('Denied', 'SecurityError'));
        const write = vi.spyOn(store, 'putAll').mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
        try {
            const paid = PrivatePayment.create({ ...payment, status: PaymentStatus.Succeeded });
            await store.updatePayments(ids, new Map([[paid.id, paid]]), first);
            expect(store.needsPaymentRefresh(displayed.id)).toBe(true);
            other.status = PaymentStatus.Succeeded;
            if (bothFail) {
                write.mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
            }
            const { changed, conflicts } = await store.updatePayments(ids, new Map([[other.id, other]]), second);
            if (bothFail) {
                expect(changed).toHaveLength(0);
                await store.putAll([stale], { snapshot: sync });
                await expect(store.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
            } else {
                expect(changed).toHaveLength(1);
                expect(changed[0].payments.find(item => item.id === other.id)?.status).toBe(PaymentStatus.Succeeded);
            }
            expect(conflicts.has(displayed.id)).toBe(true);
            await expect(store.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
            const fresh = displayed.clone();
            for (const item of fresh.payments) {
                item.status = PaymentStatus.Succeeded;
            }
            fresh.updatePricePaid();
            vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(fresh);
            await manager.orders.fetchById(displayed.id);
            expect((await store.get(displayed.id))?.openBalance).toBe(0);
        } finally {
            denied.mockRestore();
            write.mockRestore();
        }
    });

    it('skips the completed marker during subsequent filtered reads', async () => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(displayed.clone());
        await manager.orders.fetchById(displayed.id);
        expect(await store.paymentMarkerIds()).toEqual(new Set());
    });

    it.each(['scan', 'seating', 'list', 'export', 'two recoveries', 'concurrent payment failures', 'concurrent payment failures without locks', 'concurrent delayed publication without locks'])('accepts the recovered payment offline after another tab verified it (%s)', async (view) => {
        const { manager, displayed, store, fetcher } = await usePaymentSelection(true);
        const update = { baseRevision: 0, payments: new Map() };
        const concurrent = view.startsWith('concurrent');
        if (view.endsWith('without locks')) {
            withoutWebLocks();
        }
        if (!concurrent) {
            await store.invalidatePayments([displayed.id], update);
        }
        const second = new WebshopManager({} as SessionContext, manager.preview);
        try {
            const pending = new Map(second.database.unsavedPayments);
            pending.clear();
            vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(pending);
            vi.spyOn(second.database, 'setUnsavedPayments').mockImplementation((id, update) => {
                if (update) {
                    pending.set(id, update);
                } else {
                    pending.delete(id);
                }
            });
            const read = vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValue(displayed.clone());
            const delayed = view.includes('delayed');
            if (concurrent) {
                const other = new OrdersStore({ database: second.database });
                if (delayed) {
                    await store.invalidatePayments([displayed.id], update);
                    const set = Storage.keyValue.setItem.bind(Storage.keyValue);
                    const write = vi.spyOn(Storage.keyValue, 'setItem').mockImplementationOnce(async (key, value) => {
                        await second.orders.fetchById(displayed.id);
                        await set(key, value);
                    });
                    try {
                        await other.invalidatePayments([displayed.id], update);
                    } finally {
                        write.mockRestore();
                    }
                } else {
                    await Promise.all([
                        store.invalidatePayments([displayed.id], update),
                        other.invalidatePayments([displayed.id], update),
                    ]);
                    expect(other.needsPaymentRefresh(displayed.id)).toBe(true);
                }
                expect(await other.paymentInvalidation(displayed.id)).toBeTruthy();
            }
            await second.orders.fetchById(displayed.id);
            if (concurrent) {
                expect((await second.orders.get(displayed.id))?.id).toBe(displayed.id);
                expect(read).toHaveBeenCalledTimes(delayed ? 2 : 1);
            }
            if (view === 'two recoveries') {
                const latest = displayed.clone();
                latest.payments[0].status = PaymentStatus.Succeeded;
                latest.updatePricePaid();
                await new OrdersStore({ database: second.database }).invalidatePayments([displayed.id], { baseRevision: 1, payments: new Map() });
                vi.mocked(second.orders.apiClient.getById).mockResolvedValueOnce(latest);
                await second.orders.fetchById(displayed.id);
            }
        } finally {
            second.database.close();
        }
        expect(store.needsPaymentRefresh(displayed.id)).toBe(true);
        const offline = vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValue(new Error('Offline'));
        if (view === 'two recoveries') {
            expect((await manager.orders.get(displayed.id))?.openBalance).toBe(0);
        } else if (view === 'scan' || concurrent) {
            expect((await manager.orders.get(displayed.id))?.id).toBe(displayed.id);
        } else if (view === 'list' || view === 'export') {
            const sort = fetcher.extendSort!([{ key: 'status', order: ASC }, { key: 'number', order: ASC }]);
            const page = await fetcher.fetch(new LimitedFilteredRequest({ sort, limit: 10 }), { bulk: view === 'export' });
            expect(page.results.map(item => item.id)).toEqual([displayed.id]);
        } else {
            expect((await manager.getAllOrdersWithPatchedTickets()).map(order => order.id)).toEqual([displayed.id]);
        }
        expect(offline).not.toHaveBeenCalled();
        expect(store.needsPaymentRefresh(displayed.id)).toBe(false);
    });

    it('acknowledges only the recovered payment token when storage is full', async () => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        const key = manager.database.databaseName + ':payment-refresh:' + displayed.id;
        await Storage.keyValue.setItem(key, crypto.randomUUID());
        const write = vi.spyOn(Storage.keyValue, 'setItem').mockRejectedValueOnce(new DOMException('Full', 'QuotaExceededError'));
        onTestFinished(() => write.mockRestore());
        const read = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(displayed.clone());
        await manager.orders.fetchById(displayed.id);
        expect(await store.paymentInvalidation(displayed.id)).toBeFalsy();
        expect((await manager.orders.get(displayed.id))?.id).toBe(displayed.id);
        expect(read).toHaveBeenCalledOnce();
        const replacement = crypto.randomUUID();
        await Storage.keyValue.setItem(key, replacement);
        expect(await store.paymentInvalidation(displayed.id)).toBe(replacement);
        await expect(manager.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
    });

    it('keeps a failed verification in memory when an older sync page arrives and storage is full', async () => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        const fetched = vi.fn();
        manager.orders.eventBus.addListener(fetched, 'fetched', fetched);
        onTestFinished(() => manager.orders.eventBus.removeListener(fetched));
        const payment = displayed.payments[0].clone();
        payment.status = PaymentStatus.Succeeded;
        const snapshot = await manager.orders.paymentSnapshot([displayed], [payment.id]);
        await store.putAll([displayed.clone()], { snapshot: await store.paymentSnapshot() });
        const read = vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValueOnce(new Error('Verification unavailable'));
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            const write = vi.spyOn(Storage.keyValue, 'setItem').mockRejectedValueOnce(new DOMException('Full', 'QuotaExceededError'));
            onTestFinished(() => write.mockRestore());
            const unresolved = await manager.orders.updatePayments([displayed.id], new Map([[payment.id, payment]]), snapshot);
            expect([...unresolved]).toEqual([displayed.id]);
            expect(store.needsPaymentRefresh(displayed.id)).toBe(true);
            expect(await store.paymentInvalidation(displayed.id)).toBeFalsy();
            await onResultsReceived([displayed.clone()]);
        });
        await manager.orders.fetchAllUpdated();
        expect(fetched).not.toHaveBeenCalled();
        await expect(store.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        read.mockResolvedValueOnce(displayed.clone());
        await manager.orders.fetchById(displayed.id);
        expect(store.needsPaymentRefresh(displayed.id)).toBe(false);
        expect(fetched).toHaveBeenCalledOnce();
    });

    it('keeps a replacement marker published during cleanup of a recovered payment', async () => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        const key = `${manager.database.databaseName}:payment-refresh:${displayed.id}`;
        const original = crypto.randomUUID();
        const replacement = crypto.randomUUID();
        await Storage.keyValue.setItem(key, original);
        const get = Storage.keyValue.getItem.bind(Storage.keyValue);
        const read = vi.spyOn(Storage.keyValue, 'getItem');
        onTestFinished(() => read.mockRestore());
        vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            read.mockImplementationOnce(async (name) => {
                const value = await get(name);
                await Storage.keyValue.setItem(key, replacement);
                return value;
            });
            return displayed.clone();
        });
        await expect(manager.orders.fetchById(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        expect(await store.paymentInvalidation(displayed.id)).toBe(replacement);
        await expect(manager.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
    });

    it.each([false, true])('streams recovered orders for statistics after an ordinary sync (newer invalidation: %s)', async (newer) => {
        const { manager, store, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const key = `${manager.database.databaseName}:payment-refresh:${displayed.id}`;
        const write = vi.spyOn(OrdersStore.prototype, 'putAll')
            .mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
        onTestFinished(() => write.mockRestore());
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
        await paid.handle(selection(true));
        const marker = await store.paymentInvalidation(displayed.id);
        expect(marker).toBeTruthy();
        const replacement = crypto.randomUUID();
        vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            if (newer) {
                await Storage.keyValue.setItem(key, replacement);
            }
            await onResultsReceived([displayed.clone()]);
        });
        await manager.orders.fetchAllUpdated();
        const balances: number[] = [];
        const read = manager.orders.stream({ callback: order => balances.push(order.openBalance) });
        if (newer) {
            await expect(read).rejects.toMatchObject({ code: 'loading_failed' });
            expect(await store.paymentInvalidation(displayed.id)).toBe(replacement);
        } else {
            await read;
            expect(balances).toEqual([0]);
            expect(await store.paymentInvalidation(displayed.id)).toBeNull();
        }
    });

    it.each(['success', 'newer marker', 'failed GET'])('verifies persistent payment markers for statistics after reload (%s)', async (outcome) => {
        const { manager, store, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const stalePage = displayed.clone();
        const key = `${manager.database.databaseName}:payment-refresh:${displayed.id}`;
        const write = vi.spyOn(OrdersStore.prototype, 'putAll')
            .mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
        onTestFinished(() => write.mockRestore());
        request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
        await paid.handle(selection(true));
        const original = await Storage.keyValue.getItem(key);
        expect(original).toBeTruthy();
        manager.database.close();
        manager.database.setUnsavedPayments(displayed.id, null);

        const reloaded = new WebshopManager({} as SessionContext, manager.preview);
        const replacement = crypto.randomUUID();
        try {
            expect(reloaded.database.unsavedPayments.size).toBe(0);
            await expect.soft(reloaded.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
            await expect.soft(reloaded.orders.getAllRaw()).rejects.toMatchObject({ code: 'loading_failed' });
            vi.spyOn(reloaded.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
                await onResultsReceived([outcome === 'success' ? displayed.clone() : stalePage]);
            });
            const verify = vi.spyOn(reloaded.orders.apiClient, 'getById').mockImplementationOnce(async () => {
                if (outcome === 'failed GET') {
                    throw new Error('Verification failed');
                }
                if (outcome === 'newer marker') {
                    await Storage.keyValue.setItem(key, replacement);
                }
                return displayed.clone();
            });
            const sync = reloaded.orders.fetchAllUpdated();
            if (outcome === 'failed GET') {
                await expect(sync).rejects.toThrow('Verification failed');
            } else {
                await sync;
            }
            const balances: number[] = [];
            const read = reloaded.orders.stream({ callback: order => balances.push(order.openBalance) });
            if (outcome !== 'success') {
                await expect(read).rejects.toMatchObject({ code: 'loading_failed' });
                expect(await Storage.keyValue.getItem(key)).toBe(outcome === 'newer marker' ? replacement : original);
            } else {
                await read;
                expect((await reloaded.orders.get(displayed.id))!.openBalance).toBe(0);
                expect(await reloaded.orders.getAllRaw()).toHaveLength(1);
                expect(balances).toEqual([0]);
                expect(await store.paymentInvalidation(displayed.id)).toBeNull();
            }
            expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, reloaded.syncSignal);
        } finally {
            reloaded.database.close();
        }
    });

    it.each([false, true])('keeps a recovered payment in a grouped export after a delayed sync in another tab (reversed: %s)', async (reversed) => {
        const { manager, store, displayed, payment, request, paid, selection, platform } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(new Map());
        vi.spyOn(second, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(second, 'syncAll').mockResolvedValue();
        const key = `${second.database.databaseName}:payment-refresh:${displayed.id}`;
        const fetcher = useOrdersObjectFetcher(second, {}, flag => flag === 'table-list-view');
        const { builder } = paymentActions(second, platform);
        const download = vi.spyOn(builder, 'exportToExcel').mockResolvedValue();
        const action = builder.getActions().find(item => item.icon === 'download')!;
        const stale = displayed.clone();
        const selected = { ...selection(true), fetcher, markedRows: new Map([[stale.id, stale]]), getLoadedRows: () => [stale] };
        const write = vi.spyOn(OrdersStore.prototype, 'putAll')
            .mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
        onTestFinished(() => write.mockRestore());
        const refresh = vi.spyOn(second.orders.apiClient, 'getById');
        const syncing = reversed ? manager : second;
        const balance = reversed ? 100 : 0;
        vi.spyOn(syncing.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            const delayed = stale.clone();
            request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
            await paid.handle(selection(true));
            expect(await Storage.keyValue.getItem(key)).toBeTruthy();
            const recovered = reversed ? delayed.clone() : displayed.clone();
            expect(recovered.payments[0].updatedAt).toEqual(displayed.payments[0].updatedAt);
            refresh.mockImplementation(async () => recovered.clone());
            await action.handle(selected);
            expect(stale.openBalance).toBe(balance);
            expect(manager.database.unsavedPayments.has(displayed.id)).toBe(true);
            expect(refresh).toHaveBeenCalledOnce();
            expect(await store.paymentInvalidation(displayed.id)).toBeNull();
            await onResultsReceived([delayed]);
        });
        try {
            expect(await second.database.get()).not.toBe(await manager.database.get());
            await syncing.orders.fetchAllUpdated();
            if (reversed) {
                expect((await manager.orders.get(displayed.id))!.openBalance).toBe(100);
            }
            // Only the unreversed payment conflicts with the incoming unpaid page.
            expect(refresh).toHaveBeenCalledTimes(reversed ? 1 : 2);
            await action.handle(selected);
            expect(refresh).toHaveBeenCalledTimes(reversed ? 1 : 2);
            expect(download).toHaveBeenCalledTimes(2);
            expect(download.mock.calls[1][0].map(order => order.openBalance)).toEqual([balance]);
            expect((await second.orders.get(displayed.id))!.payments[0].status).toBe(reversed ? PaymentStatus.Created : PaymentStatus.Succeeded);

            if (!reversed) {
                // Tab A still has the failed write in memory, but B already cleared the shared marker.
                expect(manager.database.unsavedPayments.has(displayed.id)).toBe(true);
                vi.spyOn(manager.orders.apiClient, 'getAllUpdated').mockResolvedValueOnce();
                await manager.orders.fetchAllUpdated();
                const recover = vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValue(new Error('Offline'));
                const original = paymentActions(manager, platform).builder;
                const exportAgain = vi.spyOn(original, 'exportToExcel').mockResolvedValue();
                await original.getActions().find(item => item.icon === 'download')!.handle(selection(true));
                expect(exportAgain).toHaveBeenCalledOnce();
                expect(exportAgain.mock.calls[0][0].map(order => order.openBalance)).toEqual([0]);
                expect(manager.database.unsavedPayments.has(displayed.id)).toBe(false);
                expect((await manager.orders.get(displayed.id))!.openBalance).toBe(0);
                expect(recover).not.toHaveBeenCalled();
            }
        } finally {
            second.database.close();
        }
    });

    it.each([
        { filtered: false, deleted: false },
        { filtered: true, deleted: false },
        { filtered: false, deleted: true },
    ])('resumes a grouped export after multiple marked orders without replaying rows (filtered: $filtered, deleted: $deleted)', async ({ filtered, deleted }) => {
        const { manager, store, displayed, selection } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(new Map());
        vi.spyOn(second, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(second, 'syncAll').mockResolvedValue();
        const fetcher = useOrdersObjectFetcher(second, {}, flag => flag === 'table-list-view');
        const orders = ['b', 'c', 'd', 'e'].map((id, index) => {
            const order = displayed.clone();
            order.id = id;
            order.number = index + 2;
            order.payments[0].id = 'payment-' + id;
            return order;
        });
        await store.putAll(orders);
        const marked = ['b', 'd'];
        await store.invalidatePayments(marked, { baseRevision: 0, payments: new Map() });
        const refresh = vi.spyOn(second.orders.apiClient, 'getByIds').mockImplementation(async ids => ids.map((id) => {
            const fresh = orders.find(order => order.id === id)!.clone();
            if (deleted) {
                fresh.status = OrderStatus.Deleted;
                return fresh;
            }
            fresh.payments[0].status = PaymentStatus.Succeeded;
            fresh.updatePricePaid();
            return fresh;
        }));
        try {
            const action = new InMemoryTableAction<PrivateOrderWithTickets>({ handler: vi.fn() });
            const pages: string[][] = [];
            const items = await action.fetchAll(new LimitedFilteredRequest({
                limit: 4, sort: selection(true).filter.sort, filter: filtered ? { amountToPay: { $gt: 0 } } : null,
            }), fetcher, {
                onResultsReceived(page) {
                    pages.push(page.map(order => order.id));
                },
            });
            expect(pages).toEqual(filtered || deleted ? [['a', 'c', 'e']] : [['a', 'b', 'c', 'd'], ['e']]);
            expect(items.map(order => order.openBalance)).toEqual(filtered || deleted ? [100, 100, 100] : [100, 0, 100, 0, 100]);
            expect(refresh).toHaveBeenCalledOnce();
            expect(refresh.mock.calls[0][0].slice().sort()).toEqual(marked);
        } finally {
            second.database.close();
            for (const id of marked) {
                const key = `${manager.database.databaseName}:payment-refresh:${id}`;
                await Storage.keyValue.removeItem(key);
                await Storage.keyValue.removeItem(key + ':recovered');
            }
        }
    });

    it('stops a grouped stream if the same order is marked again during its refresh', async () => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(new Map());
        const first = PrivateOrder.create({ id: 'first', number: 2, webshopId: displayed.webshopId });
        await store.putAll([first]);
        const invalidate = () => store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        await invalidate();
        const refresh = vi.spyOn(second.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            await invalidate();
            return displayed.clone();
        }).mockResolvedValue(undefined);
        const fetched = vi.fn();
        second.orders.eventBus.addListener(fetched, 'fetched', fetched);
        const delivered: string[] = [];
        try {
            await expect(second.streamOrdersWithPatchedTickets({
                ids: [first.id, displayed.id],
                callback: order => delivered.push(order.id),
            })).rejects.toMatchObject({ code: 'loading_failed' });
            expect(delivered).toEqual([first.id]);
            expect(refresh).toHaveBeenCalledOnce();
            expect(fetched).not.toHaveBeenCalled();
            expect(await store.paymentInvalidation(displayed.id)).toBeTruthy();
        } finally {
            second.orders.eventBus.removeListener(fetched);
            second.database.close();
        }
    });

    it.each(['payment', 'trash', 'download', 'order patch', 'order patch with newer marker'])('refreshes a stale payment in another tab after both writes fail (%s)', async (action) => {
        const { manager, store, displayed, payment, request, paid, selection, platform } = await usePaymentSelection(true);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        // Another tab shares IndexedDB and browser storage, but not the first tab's JS memory.
        vi.spyOn(second.database, 'unsavedPayments', 'get').mockReturnValue(new Map());
        const key = `${second.database.databaseName}:payment-refresh:${displayed.id}`;
        vi.spyOn(second, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(second, 'syncAll').mockResolvedValue();
        const fetcher = useOrdersObjectFetcher(second, {}, flag => flag === 'table-list-view');
        const reversal = paymentActions(second, platform);
        const stale = displayed.clone();
        const selected = { ...selection(true), fetcher, markedRows: new Map([[stale.id, stale]]), getLoadedRows: () => [stale] };
        const write = vi.spyOn(OrdersStore.prototype, 'putAll')
            .mockRejectedValueOnce(new Error('Write failed')).mockRejectedValueOnce(new Error('Retry failed'));
        onTestFinished(() => write.mockRestore());
        try {
            expect(await second.database.get()).not.toBe(await manager.database.get());
            request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded })] });
            await paid.handle(selection(true));
            expect(displayed.openBalance).toBe(0);

            const marker = await Storage.keyValue.getItem(key);
            expect(marker).toMatch(/^1:[a-f0-9-]{36}$/i);
            if (action.startsWith('order patch')) {
                const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
                patches.addPatch(PrivateOrder.patch({ id: displayed.id, status: OrderStatus.Prepared }));
                const updated = displayed.clone();
                updated.status = OrderStatus.Prepared;
                const newer = action === 'order patch with newer marker' ? crypto.randomUUID() : null;
                vi.spyOn(second.tickets, 'fetchAllUpdated').mockResolvedValue();
                vi.spyOn(second.orders.apiClient, 'putPatches').mockImplementationOnce(async () => {
                    if (newer) {
                        await Storage.keyValue.setItem(key, newer);
                    }
                    return [updated];
                });
                const fetched = vi.fn();
                second.orders.eventBus.addListener({}, 'fetched', fetched);
                const result = second.orders.putPatches(patches);
                if (newer) {
                    await expect(result).rejects.toBeInstanceOf(StalePaymentError);
                    expect(fetched).not.toHaveBeenCalled();
                } else {
                    expect(await result).toEqual([updated]);
                    expect(fetched).toHaveBeenCalledOnce();
                    expect(await new OrdersStore({ database: second.database }).get(displayed.id)).toMatchObject({ status: OrderStatus.Prepared, openBalance: 0 });
                }
                expect(await store.paymentInvalidation(displayed.id)).toBe(newer);
                return;
            }
            const refresh = vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(undefined).mockResolvedValueOnce(displayed.clone());
            if (action !== 'payment') {
                const remove = vi.spyOn(reversal.builder, 'deleteOrders').mockResolvedValue();
                const download = vi.spyOn(reversal.builder, 'exportToExcel').mockResolvedValue();
                const grouped = reversal.builder.getActions().find(item => item.icon === action)!;
                const unpaid = {
                    ...selected,
                    filter: new LimitedFilteredRequest({
                        sort: selected.filter.sort, limit: 2, filter: { amountToPay: { $gt: 0 } },
                    }),
                    cachedAllValues: [stale],
                };
                await expect(grouped.handle(unpaid)).rejects.toMatchObject({ code: 'loading_failed' });
                expect(await Storage.keyValue.getItem(key)).toBe(marker);
                expect(remove).not.toHaveBeenCalled();
                expect(download).not.toHaveBeenCalled();
                await grouped.handle(unpaid);
                expect(remove).not.toHaveBeenCalled();
                expect(download).not.toHaveBeenCalled();
                if (action === 'download') {
                    await grouped.handle(selected);
                    expect(download).toHaveBeenCalledOnce();
                    expect(download.mock.calls[0][0].map(order => order.openBalance)).toEqual([0]);
                }
                expect(refresh).toHaveBeenCalledTimes(2);
                expect(await store.paymentInvalidation(displayed.id)).toBeNull();
                expect((await second.orders.get(stale.id))!.openBalance).toBe(0);
                return;
            }
            await expect(reversal.paid.handle(selected)).rejects.toMatchObject({ code: 'loading_failed' });
            expect(await Storage.keyValue.getItem(key)).toBe(marker);
            expect(reversal.request).not.toHaveBeenCalled();
            reversal.request.mockResolvedValueOnce({ data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Created })] });
            await reversal.unpaid.handle(selected);
            expect(await store.paymentInvalidation(displayed.id)).toBeNull();
            expect(refresh).toHaveBeenCalledTimes(2);
            expect(reversal.request).toHaveBeenCalledOnce();
            expect(reversal.request.mock.calls[0][0]).toMatchObject({ body: { changes: [{ patch: { status: PaymentStatus.Created } }] } });
            expect(stale.openBalance).toBe(100);
            await reversal.unpaid.handle(selected);
            expect(refresh).toHaveBeenCalledTimes(2);
            expect(reversal.request).toHaveBeenCalledOnce();
        } finally {
            second.database.close();
        }
    });

    it.each([false, true])('verifies a shared same-second reversal for every order (conflict first: %s)', async (first) => {
        const { manager, displayed, store, payment } = await usePaymentSelection(true);
        const other = displayed.clone();
        other.id = 'b';
        other.number = 2;
        await store.putAll([other]);
        const snapshot = await manager.orders.paymentSnapshot([displayed], [payment.id]);
        const paid = PrivatePayment.create({ ...payment, status: PaymentStatus.Succeeded, updatedAt: new Date(2000) });
        snapshot.byOrder.set(other.id, [payment.id]);
        const orders = first ? [other, displayed] : [displayed, other];
        for (const order of orders) {
            order.payments[0].updatedAt = paid.updatedAt;
            order.updatePricePaid();
        }
        vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValue(other.clone());
        await manager.orders.fetchById(other.id);
        const verify = vi.spyOn(manager.orders.apiClient, 'getByIds').mockResolvedValue(orders);
        const payments = new Map([[paid.id, paid]]);
        const ids = orders.map(order => order.id);
        await manager.orders.updatePayments(ids, payments, snapshot);
        expect(verify).toHaveBeenCalledOnce();
        expect(new Set(verify.mock.calls[0][0])).toEqual(new Set(ids));
        expect(payments.get(payment.id)?.status).toBe(PaymentStatus.Created);
        for (const id of ids) {
            expect((await store.get(id))?.openBalance).toBe(100);
        }
    });

    it.each([
        { pay: true, relation: true },
        { pay: false, relation: true },
        { pay: 'newer reversal', relation: true },
        { pay: true, relation: false },
        { pay: false, relation: false },
    ])('updates a shared payment across orders when only one is selected (paid: $pay, webshop relation: $relation)', async ({ pay, relation }) => {
        const { manager, store, displayed, payment, request, paid, unpaid, selection } = await usePaymentSelection(true);
        displayed.payments[0].status = pay ? PaymentStatus.Created : PaymentStatus.Succeeded;
        displayed.updatePricePaid();
        const other = displayed.clone();
        other.id = 'b';
        other.number = 2;
        if (pay === 'newer reversal') {
            other.payments[0].updatedAt = new Date(3000);
        }
        const foreign = displayed.clone();
        foreign.webshopId = 'another-webshop';
        foreign.id = 'foreign';
        const unrelated = displayed.clone();
        unrelated.id = 'unrelated';
        unrelated.payments[0].id = 'different-payment';
        const linked = relation ? [displayed, other, foreign] : [displayed, other, foreign, unrelated];
        await store.putAll(relation ? [displayed, other] : linked);
        const update = vi.spyOn(manager.orders, 'updatePayments');
        const status = pay ? PaymentStatus.Succeeded : PaymentStatus.Created;
        const response = PaymentGeneral.create({
            ...payment, status, updatedAt: new Date(2000), price: 200,
            balanceItemPayments: linked.map(order => BalanceItemPaymentDetailed.create({
                price: 100,
                balanceItem: BalanceItem.create({
                    orderId: order.id,
                    relations: relation || order === displayed
                        ? new Map([[BalanceItemRelationType.Webshop, BalanceItemRelation.create({ id: order.webshopId })]])
                        : new Map(),
                }),
            })),
        });
        request.mockResolvedValueOnce({ data: [response] });
        await (pay ? paid : unpaid).handle(selection(true));
        expect(request).toHaveBeenCalledOnce();
        expect.soft(update.mock.calls[0]?.[0]).toEqual([displayed.id, other.id]);
        expect(displayed.payments[0].status).toBe(pay === true ? PaymentStatus.Succeeded : PaymentStatus.Created);
        for (const order of [displayed, other]) {
            const stored = await store.get(order.id);
            expect(stored?.payments[0].status).toBe(pay === true ? PaymentStatus.Succeeded : PaymentStatus.Created);
            expect(stored?.openBalance).toBe(pay === true ? 0 : 100);
        }
    });

    it.each([true, false, 'failed'])('keeps a newer synced payment when a delayed response arrives (display refreshed: %s)', async (refreshed) => {
        const { store, displayed, payment, request, paid, selection } = await usePaymentSelection(true);
        const status = refreshed === 'failed' ? PaymentStatus.Failed : PaymentStatus.Pending;
        const published: PaymentStatus[] = [];
        GlobalEventBus.addListener(published, 'paymentPatch', (item: PaymentGeneral) => {
            published.push(item.status);
        });
        onTestFinished(() => {
            GlobalEventBus.removeListener(published);
        });
        request.mockImplementationOnce(async () => {
            const synced = (await store.get(displayed.id))!;
            synced.balanceItems[0].payments[0].payment.status = status;
            synced.balanceItems[0].payments[0].payment.updatedAt = new Date(3000);
            await store.putAll([synced]);
            if (refreshed) {
                displayed.deepSet(synced);
                displayed.balanceItems[0].payments[0].payment.updatedAt = new Date(4000);
            }
            return { data: [PaymentGeneral.create({ ...payment, status: PaymentStatus.Succeeded, updatedAt: new Date(2000) })] };
        });
        await paid.handle(selection(true));
        expect(published).toEqual([status]);
        const stored = (await store.get(displayed.id))!;
        expect(stored.balanceItems[0].payments[0].payment.updatedAt).toEqual(new Date(3000));
        expect(displayed.balanceItems[0].payments[0].payment.updatedAt).toEqual(new Date(refreshed ? 4000 : 3000));
        for (const current of [stored, displayed]) {
            expect(current.balanceItems[0].payments[0].payment.status).toBe(status);
            expect(current.openBalance).toBe(100);
        }
    });

    it('recovers the order before checking a cached ticket with a stale payment', async () => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        const fresh = displayed.clone();
        fresh.status = OrderStatus.Canceled;
        const refresh = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(fresh);
        const order = await getTicketOrder(manager.orders, displayed.id, async fetch => ({ result: await fetch() }));
        expect(refresh).toHaveBeenCalledExactlyOnceWith(displayed.id);
        expect(order?.status).toBe(OrderStatus.Canceled);
    });

    it('keeps stale payment data unavailable when a ticket is checked offline', async () => {
        const { manager, displayed, store } = await usePaymentSelection(true);
        await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        const refresh = vi.spyOn(manager.orders.apiClient, 'getById');
        await expect(getTicketOrder(manager.orders, displayed.id, async () => 'offline')).rejects.toMatchObject({ code: 'loading_failed' });
        expect(refresh).not.toHaveBeenCalled();
    });

    it('sorts an unfiltered grouped export after recovering a changed status', async () => {
        const { manager, displayed, fetcher, selection, store } = await usePaymentSelection(true);
        const other = PrivateOrderWithTickets.create({ id: 'b', number: 2, webshopId: displayed.webshopId, status: OrderStatus.Created });
        await store.putAll([other]);
        await store.invalidatePayments([displayed.id], { baseRevision: 0, payments: new Map() });
        const fresh = displayed.clone();
        fresh.status = OrderStatus.Completed;
        const refresh = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(fresh);
        const action = new InMemoryTableAction<PrivateOrderWithTickets>({ handler: vi.fn() });
        const items = await action.fetchAll(new LimitedFilteredRequest({ limit: 1, sort: selection(true).filter.sort }), fetcher);
        expect(items.map(item => item.id)).toEqual([other.id, displayed.id]);
        expect(refresh).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
    });

    it('verifies multiple payment conflicts together when an order sync cleared the rows', async () => {
        const { manager, displayed } = await usePaymentSelection(true);
        const orders = Array.from({ length: 25 }, (_, i) => {
            const order = displayed.clone();
            order.id = 'cleared-' + i;
            order.number = i + 2;
            order.payments[0].id = 'payment-' + i;
            return order;
        });
        const ids = orders.map(order => order.id);
        const payments = new Map(orders.map(order => [order.payments[0].id, order.payments[0]]));
        const snapshot = await manager.orders.paymentSnapshot(orders, [...payments.keys()]);
        const single = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementation(async id => orders.find(order => order.id === id)!.clone());
        const batch = vi.spyOn(manager.orders.apiClient, 'getByIds').mockResolvedValueOnce(orders.map(order => order.clone()));
        const published = vi.fn();
        manager.orders.eventBus.addListener(published, 'fetched', published);
        onTestFinished(() => manager.orders.eventBus.removeListener(published));
        expect(await manager.orders.updatePayments(ids, payments, snapshot)).toEqual(new Set());
        expect(single).not.toHaveBeenCalled();
        expect(batch).toHaveBeenCalledOnce();
        expect(published).toHaveBeenCalledOnce();
        expect(published.mock.calls[0][0]).toHaveLength(ids.length);
    });

    it.each(['filtered export', 'list and count', 'before payment', 'export without locks', 'reload without locks'])('reads recovery markers linearly in the same tab (%s)', async (mode) => {
        const { manager, store, displayed, selection, fetcher } = await usePaymentSelection(true);
        if (mode.endsWith('without locks')) {
            withoutWebLocks();
        }
        const orders = Array.from({ length: 24 }, (_, i) => {
            const order = displayed.clone();
            order.id = 'pending-' + i;
            order.number = i + 2;
            order.payments[0].id = 'payment-' + i;
            return order;
        });
        const ids = orders.map(order => order.id);
        await store.putAll(orders);
        await store.invalidatePayments(ids, { baseRevision: 0, payments: new Map() });
        onTestFinished(async () => {
            for (const id of ids) {
                const key = manager.database.databaseName + ':payment-refresh:' + id;
                await Storage.keyValue.removeItem(key);
                await Storage.keyValue.removeItem(key + ':recovered');
                for (const token of Storage.keyValue.keysWithPrefix?.(key + ':pending:') ?? []) {
                    await Storage.keyValue.removeItem(token);
                }
            }
        });
        const scans = vi.spyOn(Storage.keyValue, 'keysWithPrefix');
        onTestFinished(() => scans.mockRestore());
        const reads = vi.spyOn(Storage.keyValue, 'getItem');
        onTestFinished(() => reads.mockRestore());
        const refresh = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementation(async id => orders.find(order => order.id === id)!.clone());
        const batch = vi.spyOn(manager.orders.apiClient, 'getByIds').mockResolvedValue(orders.map(order => order.clone()));
        const published = vi.fn();
        manager.orders.eventBus.addListener(published, 'fetched', published);
        onTestFinished(() => manager.orders.eventBus.removeListener(published));
        const request = new LimitedFilteredRequest({
            limit: 30, sort: selection(true).filter.sort, filter: { amountToPay: { $gt: 0 } },
        });
        if (mode === 'reload without locks') {
            for (const id of ids) {
                manager.database.setUnsavedPayments(id, null);
            }
            batch.mockRejectedValueOnce(new Error('Verification offline'));
            await expect(manager.orders.refreshInvalidatedCandidates(new Set(ids))).rejects.toMatchObject({ code: 'loading_failed' });
            expect(batch).toHaveBeenCalledOnce();
            expect(scans.mock.calls.length).toBeLessThan(12);
            return;
        }
        if (mode === 'list and count') {
            const signal = new AbortController().signal;
            const [page, total] = await Promise.all([
                fetcher.fetch(request, { signal }),
                fetcher.fetchCount(new CountFilteredRequest({ filter: request.filter }), { signal }),
            ]);
            expect(total).toBe(ids.length + 1);
            expect(page.results.map(order => order.id).sort()).toEqual([displayed.id, ...ids].sort());
        } else if (mode === 'before payment') {
            const selected = orders.map((order) => {
                const stale = order.clone();
                stale.balanceItems = [];
                return stale;
            });
            await manager.orders.refreshUnsavedPayments(selected);
            expect(selected.map(order => order.openBalance)).toEqual(orders.map(order => order.openBalance));
        } else {
            const action = new InMemoryTableAction<PrivateOrderWithTickets>({ handler: vi.fn() });
            const exported = await action.fetchAll(request, fetcher);
            expect(exported.map(order => order.id).sort()).toEqual([displayed.id, ...ids].sort());
        }
        expect(refresh).not.toHaveBeenCalled();
        expect(batch).toHaveBeenCalledOnce();
        expect(published).toHaveBeenCalledOnce();
        expect(published.mock.calls[0][0]).toHaveLength(ids.length);
        const acknowledgements = reads.mock.calls.filter(([key]) => key.endsWith(':recovered'));
        expect(acknowledgements.length).toBeLessThanOrEqual(8 * ids.length);
        if (mode.endsWith('without locks')) {
            expect(scans.mock.calls.length).toBeLessThan(12);
        }
    });

    it.each([
        { size: 1, denied: false }, { size: 24, denied: false },
        { size: 1, denied: true }, { size: 24, denied: true },
    ])('shares recovery between list and count when marker storage is unavailable ($size orders, read denied: $denied)', async ({ size, denied }) => {
        const { manager, store, displayed, selection, fetcher } = await usePaymentSelection(true);
        const orders = Array.from({ length: size }, (_, i) => {
            const order = displayed.clone();
            order.id = 'pending-' + i;
            order.number = i + 2;
            order.payments[0].id = 'payment-' + i;
            return order;
        });
        await store.putAll(orders);
        if (denied) {
            const fail = () => {
                throw new DOMException('Denied', 'SecurityError');
            };
            const keys = vi.spyOn(Storage.keyValue, 'keysWithPrefix').mockImplementation(fail);
            const read = vi.spyOn(Storage.keyValue, 'getItem').mockImplementation(fail);
            onTestFinished(() => {
                keys.mockRestore();
                read.mockRestore();
            });
        }
        const write = vi.spyOn(Storage.keyValue, 'setItem').mockRejectedValue(new DOMException('Full', 'QuotaExceededError'));
        try {
            await store.invalidatePayments(orders.map(order => order.id), { baseRevision: 0, payments: new Map() });
        } finally {
            write.mockRestore();
        }
        const single = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValue(orders[0].clone());
        const batch = vi.spyOn(manager.orders.apiClient, 'getByIds').mockResolvedValue(orders.map(order => order.clone()));
        const signal = new AbortController().signal;
        const [page, total] = await Promise.all([
            fetcher.fetch(new LimitedFilteredRequest({ sort: selection(true).filter.sort, limit: 30 }), { signal }),
            fetcher.fetchCount(new CountFilteredRequest({}), { signal }),
        ]);
        expect(total).toBe(size + 1);
        expect(page.results).toHaveLength(size + 1);
        expect(single).toHaveBeenCalledTimes(size === 1 ? 1 : 0);
        expect(batch).toHaveBeenCalledTimes(size === 1 ? 0 : 1);
        for (const order of orders) {
            expect(store.needsPaymentRefresh(order.id)).toBe(false);
        }
    });

    it('reads only the target payment markers for a recovery batch', async () => {
        const { manager, store, displayed } = await usePaymentSelection(true);
        const ids = Array.from({ length: 20 }, (_, i) => 'pending-' + i);
        const orders = ids.map((id, i) => {
            const order = displayed.clone();
            order.id = id;
            order.number = i + 2;
            order.payments[0].id = 'payment-' + id;
            return order;
        });
        await store.putAll(orders);
        await manager.orders.paymentSnapshot(orders, orders.map(order => order.payments[0].id));
        const revisions = vi.spyOn(IDBObjectStore.prototype, 'get');
        onTestFinished(() => revisions.mockRestore());
        const keys = vi.spyOn(IDBObjectStore.prototype, 'getAllKeys');
        onTestFinished(() => keys.mockRestore());
        await store.invalidatePayments(ids, { baseRevision: 0, payments: new Map() });
        const reads = vi.spyOn(OrdersStore.prototype, 'paymentInvalidation');
        onTestFinished(() => reads.mockRestore());
        const verify = vi.spyOn(manager.orders.apiClient, 'getByIds').mockResolvedValueOnce(orders.map(order => order.clone()));
        await manager.orders.refreshInvalidatedCandidates(new Set(ids));
        expect(verify).toHaveBeenCalledOnce();
        expect(reads.mock.calls.length).toBeLessThanOrEqual(ids.length * 6);
        expect(keys).not.toHaveBeenCalled();
        const lookups = revisions.mock.calls.filter(([key]) => Array.isArray(key) && key[0] === WebshopSettingsKeys.OrdersPaymentRevision);
        expect(lookups).toHaveLength(ids.length);
    });

    it.each([false, true])('clears the open order and announces a confirmed deletion when storage stays full (list: %s)', async (enabled) => {
        const { manager, store, displayed, platform } = await usePaymentSelection(enabled);
        const { builder } = paymentActions(manager, platform);
        displayed.data.customer.firstName = 'Sam';
        await store.putAll([displayed]);
        const removed = displayed.clone();
        removed.status = OrderStatus.Deleted;
        removed.data.removePersonalData();
        removed.number = null;
        vi.spyOn(manager, 'backgroundReloadWebshop').mockImplementation(() => {});
        vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
        vi.spyOn(manager.orders.apiClient, 'putPatches').mockResolvedValueOnce([removed]);
        vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(removed.clone());
        const write = vi.spyOn(OrdersStore.prototype, 'putAll').mockRejectedValue(new DOMException('Full', 'QuotaExceededError'));
        const deleted = vi.fn();
        manager.orders.eventBus.addListener(deleted, 'deleted', deleted);
        onTestFinished(() => {
            write.mockRestore();
            manager.orders.eventBus.removeListener(deleted);
        });
        await builder.markAs([displayed], OrderStatus.Deleted);
        expect(write).toHaveBeenCalledTimes(2);
        expect.soft(displayed.data.customer).toEqual(removed.data.customer);
        expect.soft(displayed.number).toBeNull();
        expect.soft(deleted).toHaveBeenCalledExactlyOnceWith([removed], 'deleted');
        await expect(store.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
    });

    it.each([
        { before: OrderStatus.Created, after: OrderStatus.Canceled },
        { before: OrderStatus.Created, after: OrderStatus.Deleted },
        { before: OrderStatus.Canceled, after: OrderStatus.Created },
    ])('does not reopen the webshop after a confirmed change from $before to $after during close', async ({ before, after }) => {
        const { manager, displayed, platform } = await usePaymentSelection(true);
        const { builder } = paymentActions(manager, platform);
        displayed.status = before;
        const confirmed = displayed.clone();
        confirmed.status = after;
        const reload = vi.spyOn(manager, 'backgroundReloadWebshop').mockImplementation(() => {});
        const submit = vi.spyOn(manager.orders.apiClient, 'putPatches').mockImplementationOnce(async () => {
            manager.closeDatabase();
            return [confirmed];
        });
        await builder.markAs([displayed], after);
        expect(submit).toHaveBeenCalledOnce();
        expect(displayed.status).toBe(after);
        expect(reload).not.toHaveBeenCalled();
    });

    it.each(['recovery', 'snapshot'])('does not send a payment change after closing during %s', async (step) => {
        const { manager, displayed, platform, resultToasts } = await usePaymentSelection(true);
        const { builder, request } = paymentActions(manager, platform);
        const signal = manager.syncSignal;
        const delayed = pause();
        const get = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            await delayed.pending;
            return displayed.clone();
        });
        const read = manager.orders.paymentSnapshot.bind(manager.orders);
        const snapshot = vi.spyOn(manager.orders, 'paymentSnapshot');
        if (step === 'recovery') {
            manager.database.setUnsavedPayments(displayed.id, { baseRevision: 0, payments: new Map() });
        } else {
            snapshot.mockImplementationOnce(async (...args) => {
                const state = await read(...args);
                await delayed.pending;
                return state;
            });
        }
        const change = builder.markPaid([displayed]);
        await expect.poll(() => step === 'recovery' ? get.mock.calls.length : snapshot.mock.calls.length).toBe(1);
        manager.closeDatabase();
        const open = vi.spyOn(window.indexedDB, 'open');
        onTestFinished(() => open.mockRestore());
        delayed.resume();
        await change;
        expect.soft(request).not.toHaveBeenCalled();
        expect.soft(open).not.toHaveBeenCalled();
        expect.soft(resultToasts).toHaveLength(0);
        if (step === 'recovery') {
            expect(get).toHaveBeenCalledExactlyOnceWith(displayed.id, signal);
        }
    });

    it.each(['PATCH', 'verification'])('keeps the webshop closed after payment confirmation during %s', async (step) => {
        const { manager, displayed, platform, resultToasts } = await usePaymentSelection(true);
        const { builder, request } = paymentActions(manager, platform);
        const signal = manager.syncSignal;
        const second = new WebshopManager({} as SessionContext, manager.preview);
        onTestFinished(() => second.closeDatabase());
        vi.spyOn(second.orders.apiClient, 'getAllUpdated').mockImplementationOnce(async ({ onResultsReceived }) => {
            await onResultsReceived([displayed.clone()]);
        });
        const delayed = pause();
        const paid = PaymentGeneral.create({ ...displayed.payments[0], status: PaymentStatus.Succeeded });
        request.mockImplementationOnce(async () => {
            if (step === 'verification') {
                await second.orders.fetchAllUpdated();
            } else {
                await delayed.pending;
            }
            return { data: [paid] };
        });
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
            await delayed.pending;
            const verified = displayed.clone();
            verified.payments[0].status = PaymentStatus.Succeeded;
            verified.updatePricePaid();
            return verified;
        });
        const publish = vi.fn();
        manager.orders.eventBus.addListener(publish, 'fetched', publish);
        GlobalEventBus.addListener(publish, 'paymentPatch', publish);
        onTestFinished(() => {
            manager.orders.eventBus.removeListener(publish);
            GlobalEventBus.removeListener(publish);
        });
        const change = builder.markPaid([displayed]);
        await expect.poll(() => step === 'PATCH' ? request.mock.calls.length : verify.mock.calls.length).toBe(1);
        manager.closeDatabase();
        const open = vi.spyOn(window.indexedDB, 'open');
        onTestFinished(() => open.mockRestore());
        delayed.resume();
        await change;
        expect.soft(open).not.toHaveBeenCalled();
        open.mockRestore();
        expect.soft(publish).not.toHaveBeenCalled();
        expect.soft(resultToasts).toHaveLength(0);
        expect.soft(displayed.openBalance).toBe(100);
        if (step === 'PATCH') {
            expect(verify).not.toHaveBeenCalled();
            expect((await second.orders.get(displayed.id))?.openBalance).toBe(0);
        } else {
            expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, signal);
            await expect(second.orders.get(displayed.id)).rejects.toMatchObject({ code: 'loading_failed' });
        }
    });

    it.each([false, true])('acknowledges a saved cancellation when local storage and verification fail (list: %s)', async (enabled) => {
        const { manager, store, displayed, platform, resultToasts } = await usePaymentSelection(enabled);
        const { builder } = paymentActions(manager, platform);
        const reload = vi.spyOn(manager, 'backgroundReloadWebshop').mockImplementation(() => {});
        vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
        const submit = vi.spyOn(manager.orders.apiClient, 'putPatches').mockImplementationOnce(async () => {
            abortNextOrderWrite();
            const canceled = displayed.clone();
            canceled.status = OrderStatus.Canceled;
            return [canceled];
        });
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValueOnce(new Error('Verification offline'));
        await builder.markAs([displayed], OrderStatus.Canceled);
        expect(submit).toHaveBeenCalledOnce();
        expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        expect(await store.paymentInvalidation(displayed.id)).toBeTruthy();
        expect(displayed.status).toBe(OrderStatus.Canceled);
        expect(reload).toHaveBeenCalledOnce();
        expect(resultToasts).toMatchObject([{ icon: 'warning yellow' }, { icon: 'warning yellow', message: $t('%VJ') }]);
    });

    it.each(['explicit', 'inverse', 'additional filter', 'list', 'count', 'selection'])('recovers a newly matching order before applying a grouped status filter (%s)', async (mode) => {
        const { manager, store, displayed, selection, fetcher } = await usePaymentSelection(true);
        const other = displayed.clone();
        other.id = 'b';
        other.number = 2;
        await store.putAll([other]);
        const key = manager.database.databaseName + ':payment-refresh:' + other.id;
        await Storage.keyValue.setItem(key, crypto.randomUUID());
        onTestFinished(() => Storage.keyValue.removeItem(key));
        const completed = displayed.clone();
        completed.status = OrderStatus.Completed;
        const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        patches.addPatch(PrivateOrder.patch({ id: displayed.id, status: completed.status }));
        vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
        vi.spyOn(manager.orders.apiClient, 'putPatches').mockImplementationOnce(async () => {
            abortNextOrderWrite();
            return [completed.clone()];
        });
        const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValueOnce(new Error('Verification offline'));
        await expect(manager.orders.putPatches(patches)).rejects.toThrow();
        expect(await store.paymentInvalidation(displayed.id)).toBeTruthy();
        verify.mockClear().mockResolvedValueOnce(completed.clone());
        const filter = mergeFilters([
            mode === 'inverse' ? { $not: { id: { $in: [other.id] } } } : { id: { $in: [displayed.id] } },
            { status: { $in: [OrderStatus.Completed] } },
            mode === 'additional filter' ? { amountToPay: { $gt: 0 } } : null,
        ]);
        const action = new InMemoryTableAction<PrivateOrderWithTickets>({ handler: vi.fn() });
        const request = new LimitedFilteredRequest({ sort: selection(true).filter.sort, limit: 1, filter });
        if (mode === 'count') {
            expect(await fetcher.fetchCount(new CountFilteredRequest({ filter }))).toBe(1);
        } else if (mode === 'list') {
            const page = await fetcher.fetch(request);
            expect(page.results.map(order => order.id)).toEqual([displayed.id]);
            expect(page.results[0].status).toBe(OrderStatus.Completed);
        } else if (mode === 'selection') {
            const { items } = await action.getSelection({ ...selection(true), filter: request }, {});
            expect(items.map(order => order.status)).toEqual([OrderStatus.Completed]);
        } else {
            const exported = await action.fetchAll(request, fetcher);
            expect(exported.map(order => order.id)).toEqual([displayed.id]);
        }
        expect(verify).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        expect(await store.paymentInvalidation(other.id)).toBeTruthy();
    });

    it.each([false, true])('protects deletion from a cached detail after payment in another tab (during confirmation: %s)', async (during) => {
        const { manager, displayed, platform } = await usePaymentSelection(true);
        const { builder } = paymentActions(manager, platform);
        const selected = builder.getOrderSelection(displayed);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        onTestFinished(() => second.closeDatabase());
        const paid = displayed.clone();
        paid.payments[0].status = PaymentStatus.Succeeded;
        paid.updatePricePaid();
        const pay = () => new OrdersStore({ database: second.database }).putAll([paid]);
        if (!during) {
            await pay();
        }
        const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
        onTestFinished(() => confirm.mockRestore());
        if (during) {
            confirm.mockImplementationOnce(async () => {
                await pay();
                return true;
            });
        }
        const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
        await builder.getActions().find(item => item.icon === 'trash')!.handle(selected);
        expect(confirm).toHaveBeenCalled();
        if (!during) {
            expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: $t('%1Na'), destructive: false }));
        }
        expect(markAs).not.toHaveBeenCalled();
    });

    it('stops bulk deletion if a hidden order is paid during confirmation', async () => {
        const { manager, store, displayed, selection, platform } = await usePaymentSelection(true);
        const other = PrivateOrderWithTickets.create({ id: 'b', number: 2, webshopId: displayed.webshopId, status: OrderStatus.Created });
        await store.putAll([other]);
        const second = new WebshopManager({} as SessionContext, manager.preview);
        onTestFinished(() => second.closeDatabase());
        const { builder } = paymentActions(manager, platform);
        const markAs = vi.spyOn(builder, 'markAs').mockResolvedValue();
        const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false).mockImplementationOnce(async () => {
            const paid = displayed.clone();
            paid.payments[0].status = PaymentStatus.Succeeded;
            paid.updatePricePaid();
            await new OrdersStore({ database: second.database }).putAll([paid]);
            return true;
        });
        onTestFinished(() => confirm.mockRestore());
        const selected = selection(true);
        await builder.getActions().find(item => item.icon === 'trash')!.handle({
            ...selected,
            markedRows: new Map([[displayed.id, displayed], [other.id, other]]),
            getLoadedRows: () => [other],
            filter: new LimitedFilteredRequest({ sort: selected.filter.sort, limit: 2, filter: { id: { $in: ['a', 'b'] } } }),
        });
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
        expect(markAs).not.toHaveBeenCalled();
    });

    it.each([false, true])('protects the payment warning for hidden orders paid across deletion pages (during: %s)', async (during) => {
        const { manager, store, displayed, selection, platform, fetcher } = await usePaymentSelection(true);
        const other = PrivateOrderWithTickets.create({ id: 'b', number: 2, webshopId: displayed.webshopId, status: OrderStatus.Created });
        const paid = displayed.clone();
        paid.payments[0].status = PaymentStatus.Succeeded;
        paid.updatePricePaid();
        await store.putAll(during ? [other] : [other, paid]);
        const token = await store.getChangeToken();
        const second = new WebshopManager({} as SessionContext, manager.preview);
        onTestFinished(() => second.closeDatabase());
        const fetch = fetcher.fetch.bind(fetcher);
        const pages: string[][] = [];
        vi.spyOn(fetcher, 'fetch').mockImplementation(async (request, options) => {
            const page = await fetch(request, options);
            if (options?.bulk) {
                pages.push(page.results.map(order => order.id));
                if (during && pages.length === 1) {
                    await new OrdersStore({ database: second.database }).putAll([paid]);
                }
            }
            return page;
        });
        const { builder } = paymentActions(manager, platform);
        const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
        onTestFinished(() => confirm.mockRestore());
        const selected = selection(true);
        const markedRows = new Map([[displayed.id, displayed], [other.id, other]]);
        await builder.getActions().find(item => item.icon === 'trash')!.handle({
            ...selected,
            markedRows,
            getLoadedRows: () => [],
            isPageCurrent: async () => token === await store.getChangeToken(),
            filter: new LimitedFilteredRequest({
                sort: selected.filter.sort, limit: 1, filter: { id: { $in: [...markedRows.keys()] } },
            }),
        });
        expect(pages.slice(0, 2)).toEqual([['a'], ['b']]);
        if (during) {
            expect(confirm).not.toHaveBeenCalled();
        } else {
            expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: $t('%1Ne'), destructive: false }));
        }
    });

    it.each([OrderStatus.Canceled, OrderStatus.Deleted])('excludes a recovered %s order before freezing a grouped action by indexed status and does not delete the rest', async (status) => {
        const { manager, store, displayed, selection, platform } = await usePaymentSelection(true);
        const other = PrivateOrderWithTickets.create({ id: 'b', number: 2, webshopId: displayed.webshopId, status: OrderStatus.Created });
        await store.putAll([other]);
        const canceled = displayed.clone();
        canceled.status = status;
        await Storage.keyValue.setItem(`${manager.database.databaseName}:payment-refresh:${displayed.id}`, crypto.randomUUID());
        const refresh = vi.spyOn(manager.orders.apiClient, 'getById').mockResolvedValueOnce(canceled);
        const decode = vi.spyOn(IndexBoxDecoder.prototype, 'decode');
        onTestFinished(() => decode.mockRestore());
        const { builder } = paymentActions(manager, platform);
        const remove = vi.spyOn(builder, 'deleteOrders').mockResolvedValue();
        const selected = selection(true);
        const markedRows = new Map([[displayed.id, displayed], [other.id, other]]);
        const partial = {
            ...selected,
            markedRows,
            filter: new LimitedFilteredRequest({
                sort: selected.filter.sort, limit: 1,
                filter: { id: { $in: [...markedRows.keys()] }, status: { $in: [OrderStatus.Created] } },
            }),
        };
        const handler = vi.fn();
        await new InMemoryTableAction<PrivateOrderWithTickets>({ handler }).handle(partial);
        expect(refresh).toHaveBeenCalledExactlyOnceWith(displayed.id, manager.syncSignal);
        expect(handler).toHaveBeenCalledOnce();
        expect(handler.mock.calls[0][0].map((order: PrivateOrderWithTickets) => order.id)).toEqual([other.id]);
        expect(decode.mock.results.filter(result => result.value instanceof PrivateOrderWithTickets && result.value.id === other.id)).toHaveLength(1);
        await builder.getActions().find(item => item.icon === 'trash')!.handle(partial);
        expect(remove).not.toHaveBeenCalled();
    });

    it('skips grouped selection handlers when the marked order no longer matches', async () => {
        const { store, fetcher, sort, order } = useGroupedSelection();
        const displayed = order('a', OrderStatus.Created, 1);
        await store.putAll([order('a', OrderStatus.Completed, 1)]);
        const selection = {
            fetcher,
            filter: new LimitedFilteredRequest({ limit: 2, sort, filter: { $and: [{ id: displayed.id }, excluded] } }),
            markedRows: new Map([[displayed.id, displayed]]),
            markedRowsAreSelected: true,
        };
        const handler = vi.fn();
        await new InMemoryTableAction<PrivateOrderWithTickets>({ handler, singleSelection: true }).handle(selection);
        expect(handler).not.toHaveBeenCalled();
        await new InMemoryTableAction<PrivateOrderWithTickets>({ handler, needsSelection: false }).handle(selection);
        expect(handler).toHaveBeenCalledOnce();
    });

    it('exports every grouped order once when overlapping cached pages have the expected count', async () => {
        const { store, fetcher, sort, order } = useGroupedSelection();
        await store.putAll([
            order('a', OrderStatus.Created, 1),
            order('b', OrderStatus.Created, 2),
            order('c', OrderStatus.Prepared, 1),
            order('d', OrderStatus.Prepared, 2),
        ]);
        const filter = new LimitedFilteredRequest({ limit: 2, sort });
        const first = await fetcher.fetch(filter);
        await store.putAll([order('a', OrderStatus.Completed, 1), order('c', OrderStatus.Created, 1)]);
        const second = await fetcher.fetch(first.next!);
        const cachedAllValues = [...first.results, ...second.results];
        expect(cachedAllValues.map(item => item.id)).toEqual(['a', 'b', 'd', 'a']);
        const exported: string[] = [];
        await new InMemoryTableAction<PrivateOrderWithTickets>({
            handler: (items) => {
                exported.push(...items.map(item => item.id));
            },
        }).handle({ fetcher, filter, cachedAllValues, markedRows: new Map(), markedRowsAreSelected: null });
        expect(exported).toEqual(['c', 'b', 'd', 'a']);
    });

    it('still uses cached results and calls handlers on empty ungrouped selections', async () => {
        const { fetcher } = useGroupedSelection();
        const fetch = vi.spyOn(fetcher, 'fetch');
        const handler = vi.fn();
        await new InMemoryTableAction<PrivateOrderWithTickets>({ handler }).handle({
            fetcher,
            filter: new LimitedFilteredRequest({ limit: 2, sort: fetcher.extendSort!([{ key: 'number', order: ASC }]) }),
            cachedAllValues: [],
            markedRows: new Map(),
            markedRowsAreSelected: null,
        });
        expect(fetch).not.toHaveBeenCalled();
        expect(handler).toHaveBeenCalledExactlyOnceWith([], false);
    });

    it('pages by group, row and id only while table-list-view is enabled', async () => {
        const preview = WebshopPreview.create({ id: crypto.randomUUID() });
        const manager = new WebshopManager({} as SessionContext, preview);
        vi.spyOn(manager, 'hasRead', 'get').mockReturnValue(true);
        vi.spyOn(manager, 'syncAll').mockResolvedValue();
        const store = new OrdersStore({ database: manager.database });
        const { Created, Prepared, Collect, Completed, Canceled } = OrderStatus;
        try {
            await store.putAll([Canceled, Created, Collect, Prepared, Completed, Created, Created].map((status, i) => PrivateOrder.create({
                id: String(i),
                webshopId: preview.id,
                status,
                number: i === 5 ? 2 : 1,
            })));

            const flags = new Set<string>();
            const fetcher = useOrdersObjectFetcher(manager, {}, flag => flags.has(flag));
            async function read(sort: SortList, filter: StamhoofdFilter | null = null) {
                let request: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({ limit: 2, sort: fetcher.extendSort!(sort), filter });
                const ids: string[] = [];
                while (request) {
                    const page = await fetcher.fetch(request);
                    ids.push(...page.results.map(order => order.id));
                    expect(ids.length).toBeLessThanOrEqual(7);
                    request = page.next;
                }
                return ids;
            }

            const ascending = [{ key: 'status', order: ASC }, { key: 'number', order: DESC }];
            const legacy = [{ key: 'status', order: ASC }];
            async function checkUngrouped() {
                expect(await read(legacy)).toEqual(['0', '2', '4', '1', '5', '6', '3']);
                expect(await read(legacy, excluded)).toEqual(['0', '2', '1', '5', '6', '3']);
            }

            await checkUngrouped();
            await expect(read(ascending)).rejects.toThrow('Too many sort items');
            flags.add('table-list-view');
            manager.orders.reset();
            const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
            const cursor = vi.spyOn(IDBIndex.prototype, 'openKeyCursor');
            try {
                expect(await read(ascending, { number: { $eq: 99 } })).toEqual([]);
                expect(await read(ascending, { number: { $eq: 2 } })).toEqual(['5']);
                expect(cursor).not.toHaveBeenCalled();
                // One read for both sort values and one to decode the matching order.
                expect(reads.mock.calls.filter(([id]) => id === '5')).toHaveLength(2);
            } finally {
                cursor.mockRestore();
                reads.mockRestore();
            }
            expect(await read(ascending)).toEqual(['5', '6', '1', '3', '2', '4', '0']);
            const handler = vi.fn();
            const bulk = new InMemoryTableAction<PrivateOrderWithTickets>({ handler });
            const request = new LimitedFilteredRequest({
                limit: 2,
                filter: { $not: { id: { $in: ['4'] } } },
                sort: fetcher.extendSort!(ascending),
            });
            await bulk.handle({
                filter: request,
                fetcher,
                markedRows: new Map([['4', PrivateOrderWithTickets.create({ id: '4' })]]),
                markedRowsAreSelected: false,
            });
            expect(handler).toHaveBeenCalledOnce();
            expect(handler.mock.calls[0][0].map((item: PrivateOrder) => item.id)).toEqual(['5', '6', '1', '3', '2', '0']);
            expect(request.sort).toEqual(fetcher.extendSort!(ascending));
            expect(await read([{ key: 'status', order: DESC }, { key: 'number', order: ASC }], excluded)).toEqual(['0', '2', '3', '1', '6', '5']);
            expect(await read([...legacy, { key: 'status', order: DESC }])).toEqual(['1', '5', '6', '3', '2', '4', '0']);
            for (const order of [ASC, DESC]) {
                const byStatus = [{ key: 'status', order }];
                const expected = await read(byStatus);
                for (const key of ['checkoutMethod', 'timeSlotTime']) {
                    expect(await read([{ key, order: ASC }, ...byStatus])).toEqual(expected);
                }
            }
            await checkUngrouped();
            flags.clear();
            await checkUngrouped();
            await expect(read(ascending)).rejects.toThrow('Too many sort items');
        } finally {
            await manager.database.delete();
        }
    });
});
