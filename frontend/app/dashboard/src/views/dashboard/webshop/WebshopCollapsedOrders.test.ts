import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { EncodeMedium } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Column } from '@stamhoofd/components/tables/classes/Column';
import { InMemoryTableAction } from '@stamhoofd/components/tables/classes/TableAction';
import { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import { useTableGroupCounts } from '@stamhoofd/components/tables/hooks/useTableGroupCounts';
import { useTableSelection, VisibleRow } from '@stamhoofd/components/tables/useTableSelection';
import { getOrderListFields } from '@stamhoofd/components/webshops/getOrderListFields';
import { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { PrivateOrderWithTickets, StamhoofdFilter } from '@stamhoofd/structures';
import { Address, BalanceItemPaymentWithPrivatePayment, BalanceItemWithPrivatePayments, CartItem, CountFilteredRequest, DiscountCode, LimitedFilteredRequest, OrderStatus, PaymentMethod, PaymentStatus, Platform, PrivateOrder, PrivatePayment, PrivateWebshop, Product, RecordSettings, RecordTextAnswer, RecordType, SortItemDirection, TicketPrivate, TranslatedString, Version, WebshopPreview, WebshopTakeoutMethod, WebshopTicketType, WebshopTimeSlot, mergeFilters } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { expect, it, onTestFinished, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { createApp, effectScope, reactive, ref, shallowReactive } from 'vue';
import { IndexBoxDecoder } from './IndexBox';
import { WebshopManager } from './WebshopManager';
import { OrderRequiredFilterHelper } from './orders/OrderRequiredFilterHelper';
import OrderView from './orders/OrderView.vue';
import { useOrdersObjectFetcher } from './orders/useOrdersObjectFetcher';
import { createPrivateOrderIndexBox } from './ordersIndexedDBSorters';
import { OrdersStore } from './repositories/WebshopOrdersRepo';
import { WebshopSettingsKeys } from './repositories/WebshopSettingsStore';
import { WebshopTicketsStore } from './repositories/WebshopTicketsRepo';
import { createScannerContext } from './webshopOrderTestHelpers';
import { putInBatches, waitForRows } from './webshopTableTestHelpers';

const created = { status: { $eq: OrderStatus.Created } };

function useCollapsedOrdersTest(listEnabled = true) {
    const preview = WebshopPreview.create({ id: crypto.randomUUID() });
    const manager = new WebshopManager(createScannerContext(), preview);
    vi.spyOn(manager, 'verifyOrderAccess').mockResolvedValue();
    const sync = vi.spyOn(manager, 'syncAll').mockResolvedValue();
    const store = new OrdersStore({ database: manager.database });
    const objectFetcher = useOrdersObjectFetcher(manager, {
        requiredFilter: OrderRequiredFilterHelper.getDefault(preview.id),
    }, flag => listEnabled && flag === 'table-list-view');
    const table = new TableObjectFetcher({ objectFetcher, maxLimit: 3 });
    const status = new Column<PrivateOrderWithTickets, OrderStatus>({ name: 'status', getValue: item => item.status });
    const column = getOrderListFields([status]).find(field => field.id === 'status')!;
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], listEnabled ? { column, direction: SortItemDirection.ASC } : null);
    table.delayFetchUntil = null;
    table.minimumLimit = 3;
    const order = (number: number, status: OrderStatus) => PrivateOrder.create({ id: String(number), number, status, webshopId: preview.id });
    const decode = vi.spyOn(IndexBoxDecoder.prototype, 'decode');
    const decodedIds = () => decode.mock.results.map(result => (result.value as PrivateOrder).id);
    onTestFinished(async () => {
        decode.mockRestore();
        table.destroy();
        await manager.database.delete();
    });
    return { table, objectFetcher, store, manager, sync, order, decodedIds };
}

async function getMatchingIds({ objectFetcher, filter }: TableObjectFetcher<PrivateOrderWithTickets>, group: StamhoofdFilter) {
    const ids: string[] = [];
    await objectFetcher.fetchCount(new CountFilteredRequest({ filter: mergeFilters([filter, group]) }), { onMatch: id => ids.push(id) });
    return ids;
}

it.each([
    { search: '+32470123456', price: false },
    { search: '1', price: false },
    { search: '1', price: true },
    { search: '+32470123456', price: true },
])('never reads hidden order records for a cold exact search for $search (price: $price)', async ({ search, price }) => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    const orders = [order(1, OrderStatus.Created), order(2, OrderStatus.Prepared)];
    for (const match of orders) {
        match.data.customer.phone = '+32 470 12 34 56';
    }
    await store.putAll(orders);
    const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
    try {
        table.searchQuery = search;
        if (price) {
            table.baseFilter = { totalPrice: { $eq: orders[0].data.totalPrice } };
        }
        table.setCollapsedFilter({ $not: created });
        table.currentEndIndex = 2;
        await table.fetchIfNeeded();
        const visible = search === '1' ? [] : ['2'];
        await expect.poll(() => table.totalFilteredCount).toBe(visible.length + 1);
        expect(table.objects.map(item => item.id)).toEqual(visible);
        expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(1);
        expect(decodedIds()).toEqual(visible);
        const orderIds = reads.mock.calls.flatMap(([id], i) => {
            const store = reads.mock.contexts[i] as IDBObjectStore;
            return store.name === OrdersStore.storeName ? [id] : [];
        });
        expect(new Set(orderIds)).toEqual(new Set(visible));
    } finally {
        reads.mockRestore();
    }
});

const dateFilters: { comparison: string; filter: StamhoofdFilter; count: number }[] = [
    { comparison: 'before', filter: { $lt: new Date('2026-01-02') }, count: 2 },
    { comparison: 'from', filter: { $gte: new Date('2026-01-02') }, count: 1 },
    { comparison: 'missing', filter: { $eq: null }, count: 1 },
];

it.each(dateFilters.flatMap(test => ['validAt', 'timeSlotDate'].map(key => ({ ...test, key }))))('counts hidden orders by date without reading their records ($key, $comparison)', async ({ key, filter, count }) => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    const orders = [order(1, OrderStatus.Created), order(2, OrderStatus.Created), order(3, OrderStatus.Created)];
    orders[0].validAt = null;
    for (const [index, item] of orders.slice(1).entries()) {
        const date = new Date(Date.UTC(2026, 0, index + 1));
        if (key === 'validAt') {
            item.validAt = date;
        } else {
            item.data.timeSlot = WebshopTimeSlot.create({ date, startTime: 540 });
        }
    }
    await store.putAll(orders);
    const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
    onTestFinished(() => reads.mockRestore());
    table.baseFilter = { [key]: filter };
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount).toBe(count);
    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(count);
    expect(table.visibleCount).toBe(0);
    expect(decodedIds()).toEqual([]);
    expect(reads.mock.contexts.filter(store => (store as IDBObjectStore).name === OrdersStore.storeName)).toHaveLength(0);
});

it('counts hidden orders by checkout method ID without reading order records', async () => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    const orders = [order(1, OrderStatus.Created), order(2, OrderStatus.Created), order(3, OrderStatus.Created)];
    const first = WebshopTakeoutMethod.create({ address: Address.create({}) });
    orders[0].data.checkoutMethod = first;
    orders[1].data.checkoutMethod = WebshopTakeoutMethod.create({ address: Address.create({}) });
    await store.putAll(orders);
    table.baseFilter = { checkoutMethodId: { $in: [first.id] } };
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(1);
    const ids = await getMatchingIds(table, created);
    expect(ids).toEqual(['1']);
    expect(decodedIds()).toEqual([]);
});

const detailFilters: StamhoofdFilter[] = [
    { discountCodes: { code: { $in: ['winter'] } } },
    { items: { $elemMatch: { amount: { $gt: 0 } } } },
    { payments: { $elemMatch: { price: { $gt: 0 } } } },
    { recordAnswers: { question: { value: { $eq: 'yes' } } } },
];

it.each(detailFilters)('counts hidden orders with missing filter details without decoding them (%j)', async (filter) => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    await store.putAll([order(1, OrderStatus.Created)]);
    table.baseFilter = { $not: filter };
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(1);
    expect(decodedIds()).toEqual([]);
});

it.each([false, true])('updates and removes the stored filter details (legacy: %s)', async (legacy) => {
    const { store, manager, order, decodedIds } = useCollapsedOrdersTest();
    const item = order(1, OrderStatus.Created);
    const product = Product.create({ name: TranslatedString.create('Menu') });
    item.data.cart.items = [CartItem.create({ product, productPrice: product.prices[0] })];
    item.data.discountCodes = [DiscountCode.create({ code: 'winter' })];
    item.data.recordAnswers.set('question', RecordTextAnswer.create({ settings: RecordSettings.create({ id: 'question', type: RecordType.Text }), value: 'yes' }));
    const payment = PrivatePayment.create({ method: PaymentMethod.PointOfSale, price: 125_000, status: PaymentStatus.Succeeded });
    item.balanceItems = [BalanceItemWithPrivatePayments.create({
        payments: [BalanceItemPaymentWithPrivatePayment.create({ payment, price: payment.price })],
    })];
    await store.putAll([item, order(2, OrderStatus.Created)]);
    const db = await manager.database.get();
    const key = [WebshopSettingsKeys.OrderFilterDetails, item.id];
    if (legacy) {
        db.transaction('settings', 'readwrite').objectStore('settings').delete(key);
    }
    const matches = async () => (await store.getCandidateIds({ $and: detailFilters }, { allowGroupFilters: true })).ids;
    expect(await matches()).toEqual(new Set(['1']));
    if (!legacy) {
        expect(decodedIds()).toEqual([]);
    }
    await store.putAll([order(1, OrderStatus.Created)]);
    expect(await matches()).toEqual(new Set());
    await store.delete(item.id);
    await new Promise<void>((resolve, reject) => {
        const request = db.transaction('settings').objectStore('settings').count(key);
        request.onsuccess = () => request.result ? reject(new Error('Deleted order still indexed')) : resolve();
        request.onerror = () => reject(request.error);
    });
});

it.each([false, true])('ignores stale filter details after an older tab updates an order (another write: %s)', async (anotherWrite) => {
    const { manager, store, table, order } = useCollapsedOrdersTest();
    const item = order(1, OrderStatus.Created);
    item.data.discountCodes = [DiscountCode.create({ code: 'winter' })];
    await store.putAll([item]);

    const db = await manager.database.get();
    const transaction = db.transaction([OrdersStore.storeName, 'settings'], 'readwrite');
    const replacement = createPrivateOrderIndexBox(order(1, OrderStatus.Created));
    transaction.objectStore(OrdersStore.storeName).put(replacement.encode({ version: Version, medium: EncodeMedium.Database }));
    transaction.objectStore('settings').put(crypto.randomUUID(), WebshopSettingsKeys.OrdersChangeToken);
    if (anotherWrite) {
        await store.putAll([order(2, OrderStatus.Created)]);
    }

    table.baseFilter = { discountCodes: { code: { $in: ['winter'] } } };
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(0);
    const ids = await getMatchingIds(table, created);
    expect(ids).toEqual([]);
    await expect.poll(() => table.totalFilteredCount).toBe(0);
});

it.each(['legacy', 'partial', 'current'])('applies the status filter before recovering legacy discount details (%s)', { timeout: 60_000 }, async (cache) => {
    const { manager, table, store, order, decodedIds } = useCollapsedOrdersTest();
    const hidden = Array.from({ length: cache === 'legacy' ? 10_000 : 3 }, (_, i) => order(i + 1, OrderStatus.Created));
    const completed = order(hidden.length + 1, OrderStatus.Completed);
    completed.data.discountCodes = [DiscountCode.create({ code: 'winter' })];
    await putInBatches(store, [...hidden, completed]);
    if (cache !== 'current') {
        const db = await manager.database.get();
        const key = WebshopSettingsKeys.OrderFilterDetails;
        const settings = db.transaction('settings', 'readwrite').objectStore('settings');
        settings.delete(IDBKeyRange.bound([key], [key, []]));
        if (cache === 'legacy') {
            settings.delete(WebshopSettingsKeys.OrderFilterDetailsToken);
        } else {
            await store.putAll([hidden[0]]);
        }
    }

    table.setCollapsedFilter({ $not: created });
    const discount = { discountCodes: { code: { $in: ['winter'] } } };
    table.baseFilter = { ...discount, status: { $eq: OrderStatus.Completed } };
    expect(await table.objectFetcher.fetchCount(new CountFilteredRequest({ filter: table.filter }))).toBe(1);
    expect(decodedIds().length).toBe(cache === 'current' ? 0 : 1);
    expect(decodedIds()).toEqual(cache === 'current' ? [] : [completed.id]);

    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(0);
    expect(await table.fetchGroupCount({ status: { $eq: OrderStatus.Completed } }, new AbortController().signal)).toBe(1);
    table.baseFilter = { $and: [{ status: { $in: [OrderStatus.Completed] } }, { $not: discount }] };
    expect(await table.objectFetcher.fetchCount(new CountFilteredRequest({ filter: table.filter }))).toBe(0);
    expect(decodedIds()).toEqual(cache === 'current' ? [] : [completed.id]);
});

it.each([
    { total: 200, directSizes: [100], batchSizes: [101, 200] },
    { total: 10_000, directSizes: [100, 101], batchSizes: [5_000, 10_000] },
])('limits detail reads for sparse candidates and batches large selections of $total orders', { timeout: 60_000 }, async ({ total, directSizes, batchSizes }) => {
    const { store, order, decodedIds } = useCollapsedOrdersTest();
    const rows = Array.from({ length: total }, (_, i) => order(i + 1, OrderStatus.Created));
    const sizes = [...directSizes, ...batchSizes];
    for (const number of sizes) {
        rows[number - 1].data.discountCodes = [DiscountCode.create({ code: 'winter' })];
    }
    await putInBatches(store, rows);
    const key = WebshopSettingsKeys.OrderFilterDetails;
    const all = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    const get = vi.spyOn(IDBObjectStore.prototype, 'get');
    onTestFinished(() => {
        all.mockRestore();
        get.mockRestore();
    });

    for (const size of sizes) {
        all.mockClear();
        get.mockClear();
        const filter = { number: { $lte: size }, discountCodes: { code: { $in: ['winter'] } } };
        const matches = await store.getCandidateIds(filter, { allowGroupFilters: true });
        expect(matches.ids).toEqual(new Set(sizes.filter(number => number <= size).map(String)));
        expect(decodedIds()).toEqual([]);
        const direct = get.mock.calls.filter(([value]) => Array.isArray(value) && value[0] === key);
        const batches = all.mock.calls.flatMap(([range], i) => {
            if (range instanceof IDBKeyRange && range.lower?.[0] === key) {
                return [all.mock.results[i].value.result.length];
            }
            return [];
        });
        expect({ size, direct: direct.length, batches }).toEqual(directSizes.includes(size)
            ? { size, direct: size, batches: [] }
            : { size, direct: 0, batches: [rows.length] });
    }
});

it('keeps alternatives together when recovering legacy discount details', async () => {
    const { manager, store, order, decodedIds } = useCollapsedOrdersTest();
    const discounted = order(1, OrderStatus.Prepared);
    discounted.data.discountCodes = [DiscountCode.create({ code: 'winter' })];
    await store.putAll([discounted, order(2, OrderStatus.Completed), order(3, OrderStatus.Created)]);
    const db = await manager.database.get();
    db.transaction('settings', 'readwrite').objectStore('settings').delete(WebshopSettingsKeys.OrderFilterDetailsToken);
    const filter: StamhoofdFilter = { $and: [
        { $not: created },
        { $or: [{ status: { $eq: OrderStatus.Completed } }, { discountCodes: { code: { $in: ['winter'] } } }] },
    ] };
    const matches = await store.getCandidateIds(filter, { allowGroupFilters: true });
    expect(matches.ids).toEqual(new Set(['1', '2']));
    expect(decodedIds().sort()).toEqual(['1', '2']);
});

const legacyLookups: { lookup: StamhoofdFilter; mixed: boolean }[] = [
    { lookup: { number: { $eq: 1 } }, mixed: false },
    { lookup: { number: { $eq: 1 } }, mixed: true },
    { lookup: { id: { $eq: '1' } }, mixed: false },
    { lookup: { id: { $in: ['1', 'missing'] } }, mixed: false },
    { lookup: { id: { $in: ['1', 'missing'] } }, mixed: true },
];

it.each(legacyLookups)('limits legacy filter reads to exact candidates and reuses them across queries ($lookup, mixed: $mixed)', async ({ lookup, mixed }) => {
    const { store, manager, order, decodedIds } = useCollapsedOrdersTest();
    const item = order(1, OrderStatus.Created);
    item.data.discountCodes = [DiscountCode.create({ code: 'winter' })];
    await store.putAll([item, ...Array.from({ length: 100 }, (_, i) => order(i + 2, OrderStatus.Created))]);
    const db = await manager.database.get();
    const key = WebshopSettingsKeys.OrderFilterDetails;
    db.transaction('settings', 'readwrite').objectStore('settings').delete(IDBKeyRange.bound([key], [key, []]));
    for (const code of ['winter', 'summer']) {
        const discount = { discountCodes: { code: { $in: [code] } } };
        const ids = mixed
            ? await manager.orders.getTicketMatches(lookup, { $or: [{ ticketCount: { $gt: 0 } }, discount] }, new AbortController().signal)
            : (await store.getCandidateIds({ $and: [lookup, discount] }, { allowGroupFilters: true })).ids;
        expect([...ids]).toEqual(code === 'winter' ? ['1'] : []);
        expect(decodedIds()).toEqual(['1']);
    }
});

const timeFilters: { filter: StamhoofdFilter; id: string }[] = [
    { filter: { timeSlotStartTime: { $eq: 600 } }, id: '3' },
    { filter: { timeSlotEndTime: { $eq: 600 } }, id: '2' },
    { filter: { timeSlotStartTime: { $eq: null } }, id: '1' },
    { filter: { timeSlotEndTime: { $gt: 1440 } }, id: '3' },
    { filter: { timeSlotStartTime: { $gte: 540 }, timeSlotEndTime: { $lt: 660 } }, id: '2' },
];

it.each(timeFilters)('counts hidden orders by time without reading their records ($filter)', async ({ filter, id }) => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    const orders = [order(1, OrderStatus.Created), order(2, OrderStatus.Created), order(3, OrderStatus.Created)];
    orders[1].data.timeSlot = WebshopTimeSlot.create({ date: new Date('2026-01-02'), startTime: 540, endTime: 600 });
    orders[2].data.timeSlot = WebshopTimeSlot.create({ date: new Date('2026-01-02'), startTime: 600, endTime: 1485 });
    await store.putAll(orders);
    const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
    onTestFinished(() => reads.mockRestore());
    table.baseFilter = filter;
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(1);
    const ids = await getMatchingIds(table, created);
    expect(ids).toEqual([id]);
    expect(table.visibleCount).toBe(0);
    expect(decodedIds()).toEqual([]);
    expect(reads.mock.contexts.filter(store => (store as IDBObjectStore).name === OrdersStore.storeName)).toHaveLength(0);
});

it('only visits group keys near exact phone matches in a large collapsed group', async () => {
    const { store, order, decodedIds } = useCollapsedOrdersTest();
    const hidden = Array.from({ length: 200 }, (_, i) => order(100 + i, OrderStatus.Created));
    const visible = order(300, OrderStatus.Prepared);
    const phone = '+32470123456';
    hidden[150].data.customer.phone = phone;
    visible.data.customer.phone = phone;
    await store.putAll([...hidden, visible]);

    let visited = 0;
    const open = IDBIndex.prototype.openKeyCursor;
    const cursors = vi.spyOn(IDBIndex.prototype, 'openKeyCursor').mockImplementation(function (this: IDBIndex, ...args) {
        const request = open.apply(this, args);
        request.addEventListener('success', () => {
            if (request.result) {
                visited++;
            }
        });
        return request;
    });
    const keys = vi.spyOn(IDBIndex.prototype, 'getAllKeys');
    try {
        const result = await store.getCandidateIds({ $and: [{ phone: { $eq: phone } }, { $not: created }] }, { allowGroupFilters: true });
        expect([...result.ids]).toEqual(['300']);
        expect(result.exact).toBe(true);
        expect(decodedIds()).toEqual([]);
        const fetched = keys.mock.results.reduce((count, call) => count + (call.type === 'return' ? call.value.result.length : 0), 0);
        // Two phone matches, then the first group key and at most one seek per match.
        expect(fetched + visited).toBeLessThanOrEqual(5);
    } finally {
        keys.mockRestore();
        cursors.mockRestore();
    }
});

it.each([false, true])('stops a cancelled group cursor unless another reader still needs it (shared: %s)', async (shared) => {
    const { store, order } = useCollapsedOrdersTest();
    const phone = '+32470123456';
    const orders = [1, 2, 3].map(number => order(number, OrderStatus.Created));
    for (const match of orders) {
        match.data.customer.phone = phone;
    }
    await store.putAll(orders);
    const controller = new AbortController();
    const open = IDBIndex.prototype.openKeyCursor;
    const cursor = vi.spyOn(IDBIndex.prototype, 'openKeyCursor').mockImplementation(function (this: IDBIndex, ...args) {
        const request = open.apply(this, args);
        request.addEventListener('success', () => controller.abort(), { once: true });
        return request;
    });
    const seek = vi.spyOn(IDBCursor.prototype, 'continuePrimaryKey');
    try {
        const filter = { $and: [{ phone: { $eq: phone } }, created] };
        const first = store.getCandidateIds(filter, { signal: controller.signal, allowGroupFilters: true, count: true });
        const second = shared ? store.getCandidateIds(filter, { allowGroupFilters: true }) : undefined;
        await expect(first).rejects.toMatchObject({ name: 'AbortError' });
        if (second) {
            expect([...(await second).ids]).toEqual(['1', '2', '3']);
        } else {
            expect(seek).not.toHaveBeenCalled();
        }
        expect(cursor).toHaveBeenCalledOnce();
    } finally {
        cursor.mockRestore();
        seek.mockRestore();
    }
});

it('avoids full index cursors for a cold exact order number with a status filter', async () => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    await store.putAll([order(1, OrderStatus.Created), order(2, OrderStatus.Prepared), order(3, OrderStatus.Completed)]);
    const indexCursor = vi.spyOn(IDBIndex.prototype, 'openKeyCursor');
    const idCursor = vi.spyOn(IDBObjectStore.prototype, 'openKeyCursor');
    try {
        table.baseFilter = { status: { $in: [OrderStatus.Created, OrderStatus.Prepared] } };
        table.searchQuery = '2';
        table.setCollapsedFilter({ $not: created });
        table.currentEndIndex = 2;
        await table.fetchIfNeeded();
        await expect.poll(() => table.totalFilteredCount).toBe(1);
        expect(table.objects.map(item => item.id)).toEqual(['2']);
        expect(decodedIds()).toEqual(['2']);
        for (const [range] of indexCursor.mock.calls) {
            expect(range).toMatchObject({ lower: 'created', upper: 'created' });
        }
        expect(idCursor).not.toHaveBeenCalled();
    } finally {
        indexCursor.mockRestore();
        idCursor.mockRestore();
    }
});

it.each([false, true])('reads candidates and sort keys from the same version when another store moves an order (empty candidates: %s)', async (empty) => {
    const { table, manager, store, order } = useCollapsedOrdersTest();
    const { Created, Completed } = OrderStatus;
    const visible = empty ? [] : [order(1, Created)];
    await store.putAll([...visible, order(2, Completed), order(3, Completed)]);
    table.sort[1].order = SortItemDirection.DESC;
    const sort = manager.orders.sortGroupedIds.bind(manager.orders);
    vi.spyOn(manager.orders, 'sortGroupedIds').mockImplementationOnce(async (ids, ...args) => {
        expect([...(ids ?? [])]).toEqual(visible.map(item => item.id));
        await store.putAll([order(2, Created)]);
        return sort(ids, ...args);
    });

    table.setCollapsedFilter({ $not: { status: { $eq: Completed } } });
    table.currentEndIndex = 3;
    await table.fetchIfNeeded();
    await expect.poll(() => table.fetchingData).toBe(false);
    const beforeOpening = table.objects.map(item => item.id);
    table.setCollapsedFilter(null, { key: Completed, closed: false });
    await expect.poll(() => table.fetchingData).toBe(false);
    const expected = empty ? ['2'] : ['2', '1'];
    expect(table.objects.map(item => item.id)).toEqual([...expected, '3']);
    expect(beforeOpening).toEqual(expected);
});

it('stops automatic retries when a second store changes the candidates on both reads', async () => {
    const { table, manager, store, order } = useCollapsedOrdersTest();
    const { Created, Completed } = OrderStatus;
    await store.putAll([order(1, Created), order(2, Completed)]);
    const sort = manager.orders.sortGroupedIds.bind(manager.orders);
    const reads = vi.spyOn(manager.orders, 'sortGroupedIds');
    for (const status of [Created, Completed]) {
        reads.mockImplementationOnce(async (...args) => {
            await store.putAll([order(2, status)]);
            return sort(...args);
        });
    }

    table.setCollapsedFilter({ $not: { status: { $eq: Completed } } });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(reads).toHaveBeenCalledTimes(2);
    expect(table.errorState).toBeInstanceOf(Error);
    expect(table.objects).toEqual([]);

    table.reset();
    await waitForRows(table, () => table.objects.map(item => item.id), ['1']);
    expect(table.errorState).toBeNull();
});

it('refreshes the first search page when another store swaps two orders across a collapsed group', async () => {
    const { table, store, order } = useCollapsedOrdersTest();
    const { Created, Prepared } = OrderStatus;
    const matching = (number: number, status: OrderStatus) => {
        const item = order(number, status);
        item.data.customer.firstName = 'Anne';
        return item;
    };
    await store.putAll([matching(1, Created), matching(2, Prepared), matching(3, Prepared), matching(4, Prepared), order(5, Prepared)]);
    table.searchQuery = 'Anne';
    table.minimumLimit = 2;
    table.limit = 2;
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 1;
    await table.fetchIfNeeded();
    expect(table.objects.map(item => item.id)).toEqual(['2', '3']);
    await expect.poll(() => table.visibleCount).toBe(3);

    // Both versions have one result after the cursor at 3 and the same number of hidden orders.
    await store.putAll([matching(2, Created), matching(1, Prepared)]);
    table.setVisible(0, 2);
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(table.objects.map(item => item.id)).toEqual(['1', '3', '4']);
    expect(table.visibleCount).toBe(3);
    await expect.poll(() => table.totalFilteredCount).toBe(4);
    expect(table.totalCount).toBe(5);
    expect(table.errorState).toBeNull();
});

it('reloads the rows before a collapsed group when another store moved their last order into a later group', async () => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    const { Created, Prepared, Completed } = OrderStatus;
    await store.putAll([order(1, Created), order(2, Created), order(3, Created), order(4, Prepared), order(5, Completed)]);
    table.limit = 2;
    table.minimumLimit = 2;
    table.currentEndIndex = 4;
    table.reset();
    await waitForRows(table, () => table.objects.length, 5);
    expect(decodedIds()).toEqual(['1', '2', '3', '4', '5']);

    // The table reads through the manager's store. This writer shares only its database.
    await store.putAll([order(3, Completed)]);
    table.setCollapsedFilter({ $not: { status: { $eq: Prepared } } }, { key: Prepared, closed: true });
    await waitForRows(table, () => table.objects.map(item => [item.id, item.status]), [
        ['1', Created], ['2', Created], ['3', Completed], ['5', Completed],
    ]);
    await expect.poll(() => table.visibleCount).toBe(4);
    await expect.poll(() => table.totalFilteredCount).toBe(5);
});

it.each([
    { source: 'tickets', filtered: true },
    { source: 'patches', filtered: true },
    { source: 'tickets', filtered: false },
    { source: 'patches', filtered: false },
])('rechecks the loaded rows when another manager swaps two scans via $source (filtered: $filtered)', async ({ source, filtered }) => {
    const { table, manager, store, order, objectFetcher } = useCollapsedOrdersTest();
    const { Created, Prepared, Completed } = OrderStatus;
    await store.putAll([order(1, Created), order(2, Created), order(3, Created), order(4, Prepared), order(5, Completed)]);
    const scanned = TicketPrivate.create({ orderId: '1', secret: 'first', index: 1, total: 1, scannedAt: new Date() });
    const unscanned = TicketPrivate.create({ orderId: '2', secret: 'second', index: 1, total: 1 });
    const tickets = new WebshopTicketsStore({ database: manager.database });
    await tickets.putAll([scanned, unscanned]);
    if (filtered) {
        table.baseFilter = { ticketScanStatus: { $in: ['none'] } };
    }
    table.limit = 2;
    table.minimumLimit = 2;
    table.currentEndIndex = 4;
    table.reset();
    await waitForRows(table, () => table.objects.map(item => item.id), filtered ? ['2', '3', '4', '5'] : ['1', '2', '3', '4', '5']);
    await expect.poll(() => table.totalFilteredCount).toBe(filtered ? 4 : 5);

    const other = new WebshopManager(createScannerContext(manager.database.userId), manager.preview);
    try {
        const undo = TicketPrivate.patch({ id: scanned.id, secret: scanned.secret, scannedAt: null });
        const scan = TicketPrivate.patch({ id: unscanned.id, secret: unscanned.secret, scannedAt: new Date() });
        if (source === 'patches') {
            vi.spyOn(other.tickets, 'trySavePatches').mockResolvedValue();
            await other.tickets.putPatches([undo, scan]);
        } else {
            await new WebshopTicketsStore({ database: other.database }).putAll([scanned.patch(undo), unscanned.patch(scan)]);
        }
    } finally {
        other.database.close();
    }

    if (!filtered && source === 'tickets') {
        // A subsequent local update must not hide an earlier write from another tab.
        const third = TicketPrivate.create({ orderId: '3', secret: 'third', index: 1, total: 1 });
        await tickets.putAll([third]);
        await objectFetcher.onNewTickets(table, [third]);
    }

    table.setCollapsedFilter({ $not: { status: { $eq: Prepared } } }, { key: Prepared, closed: true });
    await expect.poll(() => table.visibleCount).toBe(filtered ? 3 : 4);
    await expect.poll(() => table.totalFilteredCount).toBe(filtered ? 4 : 5);
    await waitForRows(table, () => table.objects.map(item => item.id), filtered ? ['1', '3', '5'] : ['1', '2', '3', '5']);
    await expect.poll(() => table.objects[0]?.ticketScanStatus).toBe('none');
    if (!filtered) {
        expect(table.objects[1].ticketScanStatus).toBe('all');
    }
});

it.each([0, 2])('recounts when reopening the first group after another store added an order with %i rows visible', async (visible) => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    const otherOrders = Array.from({ length: visible }, (_, i) => order(i + 4, OrderStatus.Prepared));
    await store.putAll([order(1, OrderStatus.Created), order(2, OrderStatus.Created), ...otherOrders]);
    table.limit = 2;
    table.minimumLimit = 2;
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 4;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalCount).toBe(visible + 2);
    await expect.poll(() => table.visibleCount).toBe(visible);
    expect(decodedIds()).toEqual(otherOrders.map(item => item.id));

    await store.putAll([order(3, OrderStatus.Created)]);
    table.setCollapsedFilter(null, { key: OrderStatus.Created, closed: false });
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(table.objects.map(item => item.id)).toEqual(['1', '2', '3', ...otherOrders.map(item => item.id)]);
    expect(table.visibleCount).toBe(visible + 3);
    expect(table.totalFilteredCount).toBe(visible + 3);
    await expect.poll(() => table.totalCount).toBe(visible + 3);
});

it('recounts after a delayed reconnect sync adds an order while opening the only collapsed group', async () => {
    const { table, store, sync, order } = useCollapsedOrdersTest();
    await store.putAll([order(1, OrderStatus.Created)]);
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalCount).toBe(1);
    expect(table.visibleCount).toBe(0);
    expect(table.objectFetcher.isOffline).toBe(true);
    expect(table.retryTimer).toBeNull();

    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
        release = resolve;
    });
    sync.mockImplementationOnce(async () => {
        await pending;
        await store.putAll([order(2, OrderStatus.Created)]);
    });
    table.setCollapsedFilter(null, { key: OrderStatus.Created, closed: false });
    await expect.poll(() => sync.mock.calls.length).toBe(2);
    expect(table.objects).toEqual([]);
    release();
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalCount).toBe(2);
    expect(table.totalFilteredCount).toBe(2);
    expect(table.visibleCount).toBe(2);
    expect(sync).toHaveBeenCalledTimes(2);
});

it('recounts hidden orders from another store when reversing the group direction before reopening', async () => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    await store.putAll([order(1, OrderStatus.Created), order(2, OrderStatus.Prepared)]);
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalCount).toBe(2);
    expect(table.visibleCount).toBe(1);

    await store.putAll([order(3, OrderStatus.Created)]);
    const status = new Column<PrivateOrderWithTickets, OrderStatus>({ name: 'status', getValue: item => item.status });
    const column = getOrderListFields([status]).find(field => field.id === 'status')!;
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], { column, direction: SortItemDirection.DESC });
    table.delayFetchUntil = null;
    await table.fetchIfNeeded();
    await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
    expect(decodedIds()).toEqual(['2', '2']);
    expect(table.visibleCount).toBe(1);
    await expect.poll(() => table.totalCount).toBe(3);
    expect(table.totalFilteredCount).toBe(3);

    table.setCollapsedFilter(null, { key: OrderStatus.Created, closed: false });
    await waitForRows(table, () => table.objects.map(item => item.id), ['2', '1', '3']);
    expect(table.visibleCount).toBe(3);
});

it('only reads the next orders when collapsing a group leaves too few rows', async () => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    const before = Array.from({ length: 20 }, (_, i) => order(i + 1, OrderStatus.Created));
    const after = Array.from({ length: 120 }, (_, i) => order(i + 22, OrderStatus.Completed));
    await store.putAll([...before, order(21, OrderStatus.Prepared), ...after]);
    table.currentEndIndex = 24;
    table.reset();
    await waitForRows(table, () => table.objects.length, 25);
    table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Prepared } } }, { key: OrderStatus.Prepared, closed: true });
    await waitForRows(table, () => table.objects.map(item => item.id), [...before, ...after.slice(0, 7)].map(item => item.id));
    expect(decodedIds().slice(25)).toEqual(['26', '27', '28']);
});

it('keeps a phone lookup local to its matches when collapsing and opening a group', async () => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    const matches = [order(1, OrderStatus.Created), order(2, OrderStatus.Prepared), order(3, OrderStatus.Completed)];
    for (const match of matches) {
        match.data.customer.phone = '+32 470 12 34 56';
    }
    await store.putAll([...matches, order(4, OrderStatus.Completed)]);
    const indexCursor = vi.spyOn(IDBIndex.prototype, 'openKeyCursor');
    const idCursor = vi.spyOn(IDBObjectStore.prototype, 'openKeyCursor');
    try {
        table.searchQuery = '+32470123456';
        table.reset();
        table.setVisible(0, 2);
        await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2', '3']);

        table.setCollapsedFilter({ $not: { status: { $eq: OrderStatus.Prepared } } }, { key: OrderStatus.Prepared, closed: true });
        await waitForRows(table, () => table.objects.map(item => item.id), ['1', '3']);
        expect(decodedIds()).toEqual(['1', '2', '3']);
        table.setCollapsedFilter(null, { key: OrderStatus.Prepared, closed: false });
        await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2', '3']);
        expect(decodedIds()).toEqual(['1', '2', '3', '2']);
        for (const [range] of indexCursor.mock.calls) {
            expect(range).toMatchObject({ lower: 'prepared', upper: 'prepared' });
        }
        expect(idCursor).not.toHaveBeenCalled();
    } finally {
        indexCursor.mockRestore();
        idCursor.mockRestore();
    }
});

it('recounts partial scans in a collapsed group after undoing a scan', async () => {
    const { table, manager, store, order, decodedIds } = useCollapsedOrdersTest();
    await store.putAll([order(1, OrderStatus.Created), order(2, OrderStatus.Created), order(3, OrderStatus.Prepared)]);
    const tickets = new WebshopTicketsStore({ database: manager.database });
    const scanned = TicketPrivate.create({ orderId: '1', secret: '1a', index: 1, total: 2, scannedAt: new Date() });
    await tickets.putAll([
        scanned,
        TicketPrivate.create({ orderId: '1', secret: '1b', index: 2, total: 2 }),
        TicketPrivate.create({ orderId: '2', secret: '2a', index: 1, total: 2, scannedAt: new Date() }),
        TicketPrivate.create({ orderId: '2', secret: '2b', index: 2, total: 2 }),
    ]);
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    table.baseFilter = { id: { $in: ['1', '3'] }, ticketScanStatus: { $in: ['partial'] }, ticketScannedAt: { $neq: null } };
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(1);
    const ids = await getMatchingIds(table, created);
    expect(ids).toEqual(['1']);
    await manager.tickets.putPatch(TicketPrivate.patch({ id: scanned.id, secret: scanned.secret, scannedAt: null }));
    table.reset();
    await expect.poll(() => table.totalFilteredCount).toBe(0);
    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(0);
    expect(decodedIds()).not.toContain('1');
    expect(decodedIds()).not.toContain('2');
});

it.each([false, true])('counts unscanned tickets without decoding 10,000 collapsed orders (ticket count: %s)', { timeout: 60_000 }, async (byCount) => {
    const { table, store, manager, order, decodedIds } = useCollapsedOrdersTest();
    const hidden = Array.from({ length: 10_000 }, (_, i) => order(i + 1, OrderStatus.Created));
    await putInBatches(store, [...hidden, order(10_001, OrderStatus.Prepared)]);
    const tickets = new WebshopTicketsStore({ database: manager.database });
    const scanned = TicketPrivate.create({ orderId: '1', secret: '1', index: 1, total: 1, scannedAt: new Date() });
    const pending = TicketPrivate.create({ orderId: '2', secret: '2', index: 1, total: 1 });
    await tickets.putAll([scanned, pending]);
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    await manager.tickets.putPatch(TicketPrivate.patch({ id: pending.id, secret: pending.secret, scannedAt: new Date() }));
    table.baseFilter = byCount ? { ticketCount: { $gt: 0 } } : { ticketScanStatus: { $in: ['none'] } };
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    const reads = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    onTestFinished(() => reads.mockRestore());
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount, { timeout: 30_000 }).toBe(byCount ? 2 : 9_999);
    expect(table.objects.map(item => item.id)).toEqual(byCount ? [] : ['10001']);
    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(byCount ? 2 : 9_998);
    expect(decodedIds().filter(id => id !== '10001').length).toBe(0);
    expect(reads.mock.contexts.filter(store => (store as IDBObjectStore).name === WebshopTicketsStore.storeName)).toHaveLength(1);
});

it('counts unpaid hidden orders using the stored balances and status', { timeout: 60_000 }, async () => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    const hidden = Array.from({ length: 10_000 }, (_, i) => order(i + 1, OrderStatus.Created));
    hidden[0].data.administrationFee = 500;
    const canceled = order(10_001, OrderStatus.Canceled);
    canceled.data.administrationFee = 500;
    canceled.balanceItems = [BalanceItemWithPrivatePayments.create({ pricePaid: 300 })];
    await putInBatches(store, [...hidden, canceled]);
    const unpaid = { amountToPay: { $gt: 0 } };
    table.baseFilter = { status: { $not: { $in: [OrderStatus.Canceled, OrderStatus.Deleted] } }, ...unpaid };
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(1);
    expect(decodedIds().length).toBe(0);
    // The amount filter alone still measures the original price of a canceled order.
    const result = await store.getCandidateIds(unpaid, { allowGroupFilters: true });
    expect(result.ids).toEqual(new Set(['1', '10001']));
    // The open balance does not: what was paid goes back to the customer
    const refunds = await store.getCandidateIds({ openBalance: { $lt: 0 } }, { allowGroupFilters: true });
    expect(refunds.ids).toEqual(new Set(['10001']));
});

it.each([false, true])('reads only the single ticket match when opening the menu for 10,000 collapsed orders (mixed: %s)', { timeout: 60_000 }, async (mixed) => {
    const { table, store, manager, order, decodedIds } = useCollapsedOrdersTest();
    await putInBatches(store, Array.from({ length: 10_000 }, (_, i) => order(i + 1, OrderStatus.Created)));
    await new WebshopTicketsStore({ database: manager.database }).putAll([
        TicketPrivate.create({ orderId: '10000', secret: 'last', index: 1, total: 1, scannedAt: new Date() }),
    ]);
    const scanned = { ticketScanStatus: { $in: ['all'] } };
    table.baseFilter = mixed ? { $or: [{ status: { $in: [OrderStatus.Completed] } }, scanned] } : scanned;
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    expect(table.objects).toEqual([]);
    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(1);
    expect(decodedIds().length).toBe(0);
    const selection = createApp({}).runWithContext(() => useTableSelection(
        { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(),
    ));
    selection.isAllSelected.value = true;
    const menu = await selection.buildMenuSelection();
    expect([...menu!.singleSelection!.markedRows.keys()]).toEqual(['10000']);
    expect(decodedIds().length).toBe(1);
    expect(decodedIds()).toEqual(['10000']);
    const handler = vi.fn();
    const action = new InMemoryTableAction<PrivateOrderWithTickets>({ handler });
    await action.handle(menu!.selection);
    expect(handler.mock.calls[0][0].map((item: PrivateOrderWithTickets) => item.id)).toEqual(['10000']);
    expect(decodedIds().filter(id => id !== '10000').length).toBe(0);
});

it('combines ticket and indexed alternatives once per order under nested filters', async () => {
    const { table, store, manager, order, decodedIds } = useCollapsedOrdersTest();
    await store.putAll([
        order(1, OrderStatus.Created),
        order(2, OrderStatus.Created),
        order(3, OrderStatus.Completed),
        order(4, OrderStatus.Completed),
    ]);
    await new WebshopTicketsStore({ database: manager.database }).putAll(['2', '3'].map(orderId => TicketPrivate.create({
        orderId, secret: orderId, index: 1, total: 1, scannedAt: new Date(),
    })));
    const completed = { status: { $in: [OrderStatus.Completed] } };
    const scanned = { ticketScanStatus: { $in: ['all'] } };
    table.baseFilter = { $and: [{ $or: [completed, scanned] }, { $not: { $and: [completed, scanned] } }] };
    table.setCollapsedFilter({ $not: { $or: [created, completed] } });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    for (const group of [created, completed]) {
        expect(await table.fetchGroupCount(group, new AbortController().signal)).toBe(1);
    }
    expect(await getMatchingIds(table, { $or: [created, completed] })).toEqual(['2', '4']);
    expect(decodedIds()).toEqual([]);
});

it.each(['status', 'tickets'])('opens the menu for 10,000 collapsed orders with one read of their IDs (%s filter)', { timeout: 60_000 }, async (filtered) => {
    const { store, manager, objectFetcher, order, decodedIds, ...setup } = useCollapsedOrdersTest();
    const table = reactive(setup.table) as unknown as typeof setup.table;
    await putInBatches(store, Array.from({ length: 10_000 }, (_, i) => order(i + 1, OrderStatus.Created)));
    await putInBatches(new WebshopTicketsStore({ database: manager.database }), Array.from({ length: 10_000 }, (_, i) => TicketPrivate.create({
        orderId: String(i + 1), secret: String(i + 1), index: 1, total: 1,
    })));
    if (filtered === 'tickets') {
        table.setFilter({ ticketScanStatus: { $in: ['none'] } });
    }
    table.currentEndIndex = 2;
    table.delayFetchUntil = null;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount, { timeout: 10_000 }).toBe(10_000);
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2', '3']);
    const selection = createApp({}).runWithContext(() => useTableSelection(
        { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(), ref(true),
    ));
    selection.isAllSelected.value = true;
    const row = new VisibleRow<PrivateOrderWithTickets>();
    row.currentIndex = 0;
    row.value = table.objects[0];
    selection.toggleRow(row, false);
    table.setCollapsedFilter({ $not: created }, { key: OrderStatus.Created, closed: true });
    await waitForRows(table, () => table.objects, []);
    await expect.poll(() => table.fetchingData).toBe(false);
    await expect.poll(() => table.totalFilteredCount, { timeout: 10_000 }).toBe(10_000);
    await expect.poll(() => selection.getExpectedSelectionLength(), { timeout: 10_000 }).toBe(9_999);

    const decoded = decodedIds().length;
    const count = vi.spyOn(objectFetcher, 'fetchCount');
    const fetch = vi.spyOn(objectFetcher, 'fetch');
    const menu = (await selection.buildMenuSelection())!;
    expect(menu.selection.shownInverseSelection!.count).toBe(9_999);
    expect(menu.selection.shownInverseSelection!.loadedIds).not.toContain('1');
    expect(selection.getExpectedSelectionLength()).toBe(9_999);
    expect(count).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
    expect(decodedIds()).toHaveLength(decoded);

    // Only marked rows that are still loaded need no read at all.
    table.setCollapsedFilter(null, { key: OrderStatus.Created, closed: false });
    await expect.poll(() => table.objects.length, { timeout: 10_000 }).toBe(3);
    await expect.poll(() => table.fetchingData).toBe(false);
    selection.isAllSelected.value = false;
    row.value = table.objects[0];
    selection.toggleRow(row, true);
    count.mockClear();
    const marked = selection.buildMenuSelection();
    expect(marked).not.toBeInstanceOf(Promise);
    expect([...(await marked)!.selection.markedRows.keys()]).toEqual(['1']);
    expect(count).not.toHaveBeenCalled();
});

it('skips 10,000 collapsed orders while retaining totals and selecting hidden orders', { timeout: 30_000 }, async () => {
    const { table, store, order, decodedIds } = useCollapsedOrdersTest();
    const hidden = Array.from({ length: 10_000 }, (_, i) => order(i + 1, OrderStatus.Created));
    await putInBatches(store, [...hidden, order(10_001, OrderStatus.Prepared), order(10_002, OrderStatus.Prepared)]);
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    expect(table.objects.map(item => item.id)).toEqual(['10001', '10002']);
    expect(table.visibleCount).toBe(2);
    await expect.poll(() => table.totalCount).toBe(10_002);
    expect(table.totalFilteredCount).toBe(10_002);
    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(10_000);
    expect(decodedIds()).toEqual(['10001', '10002']);

    const selection = createApp({}).runWithContext(() => useTableSelection(
        { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(),
    ));
    selection.isAllSelected.value = true;
    expect(selection.getExpectedSelectionLength()).toBe(10_002);
    const { fetcher, filter } = selection.buildSelectionObject();
    expect(await fetcher.fetchCount(filter)).toBe(10_002);
    const selected = await fetcher.fetch(filter, { bulk: true });
    expect(selected.results.map(item => item.id)).toEqual(['1', '2', '3']);

    table.setCollapsedFilter(null, { key: OrderStatus.Created, closed: false });
    await expect.poll(() => table.objects.map(item => item.id), { timeout: 10_000 }).toEqual(['1', '2', '3']);
    expect(table.visibleCount).toBe(10_002);
    expect(decodedIds()).toEqual(['10001', '10002', '1', '2', '3', '1', '2', '3']);
});

it.each([false, true])('retries an unmatched offline grouped search with unrelated cached orders and collapsed=%s', async (collapsed) => {
    const { store, order, table, sync } = useCollapsedOrdersTest();
    await store.putAll([order(1, OrderStatus.Created)]);
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.searchQuery = '999';
    if (collapsed) {
        table.setCollapsedFilter({ $not: created });
    } else {
        table.reset();
    }
    table.currentEndIndex = 2;
    await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
    expect(table.retryTimer).not.toBeNull();
});

it.each([false, true])('refreshes the column total when an offline search reconnects with listEnabled=%s', async (listEnabled) => {
    const { store, order, table, sync, manager, objectFetcher } = useCollapsedOrdersTest(listEnabled);
    manager.orders.eventBus.addListener(manager, 'fetched', updates => objectFetcher.onOrdersChanged(table, updates));
    onTestFinished(() => manager.orders.eventBus.removeListener(manager));
    const first = order(1, OrderStatus.Created);
    const second = order(2, OrderStatus.Created);
    first.data.customer.firstName = 'Anne';
    second.data.customer.firstName = 'Anne';
    await store.putAll([first]);
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.reset();
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    expect(table.objects.map(item => item.id)).toEqual(['1']);
    expect(table.objectFetcher.isOffline).toBe(true);
    await expect.poll(() => table.totalCount).toBe(1);

    sync.mockImplementationOnce(async () => {
        await store.putAll([second]);
        await manager.orders.eventBus.sendEvent('fetched', [second]);
    });
    table.setSearchQuery('Anne');
    table.delayFetchUntil = null;
    await table.fetchIfNeeded();
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await expect.poll(() => table.totalCount).toBe(2);
    expect(sync).toHaveBeenCalledTimes(2);
});

async function useTicketReconnectTest(ticket: TicketPrivate, unscannedOnly = false) {
    const { table: rawTable, objectFetcher, store, manager, order, sync, decodedIds } = useCollapsedOrdersTest();
    const table = shallowReactive(rawTable);
    const tickets = new WebshopTicketsStore({ database: manager.database });
    await store.putAll([order(1, OrderStatus.Created), order(2, OrderStatus.Prepared)]);
    await tickets.putAll([ticket]);
    manager.tickets.eventBus.addListener(manager, 'fetched', updates => objectFetcher.onNewTickets(table, updates));
    onTestFinished(() => manager.tickets.eventBus.removeListener(manager));

    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    manager.tickets.patchesEventBus.addListener(manager, 'patched', patches => objectFetcher.onNewTicketPatches(table, patches));
    onTestFinished(() => manager.tickets.patchesEventBus.removeListener(manager));

    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    if (unscannedOnly) {
        table.baseFilter = { ticketScanStatus: { $in: ['none'] } };
    }
    table.reset();
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    expect(objectFetcher.isOffline).toBe(true);
    expect(table.objects.map(item => item.id)).toEqual(['1', '2']);
    await expect.poll(() => table.totalFilteredCount).toBe(2);

    const prepared = { status: { $eq: OrderStatus.Prepared } };
    async function reconnect(scanned: TicketPrivate) {
        sync.mockImplementationOnce(async () => {
            await tickets.putAll([scanned]);
            await manager.tickets.eventBus.sendEvent('fetched', [scanned]);
        });
        table.setCollapsedFilter({ $not: prepared }, { key: OrderStatus.Prepared, closed: true });
        await expect.poll(() => sync.mock.calls.length).toBe(2);
        await sync.mock.results.at(-1)!.value;
        await waitForRows(table, () => table.objects.map(item => item.id), ['1']);
        expect(sync).toHaveBeenCalledTimes(2);
    }

    return { table, manager, order, decodedIds, prepared, reconnect, sync, objectFetcher };
}

it.each(['fetched', 'patched'])('opens a group without restarting for two unrelated %s scans on consecutive pages', async (source) => {
    const { table, manager, objectFetcher, store, order, decodedIds } = useCollapsedOrdersTest();
    const { Created, Prepared, Completed } = OrderStatus;
    await store.putAll([order(1, Created), order(2, Prepared), order(3, Prepared), order(4, Completed), order(5, Completed)]);
    const tickets = new WebshopTicketsStore({ database: manager.database });
    const allTickets = ['2', '3', '4', '5'].map(orderId => TicketPrivate.create({ orderId, secret: 'ticket-' + orderId, index: 1, total: 1 }));
    await tickets.putAll(allTickets);
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    table.limit = 1;
    table.minimumLimit = 1;
    const completed = { status: { $eq: Completed } };
    table.setCollapsedFilter({ $not: { $or: [{ status: { $eq: Prepared } }, completed] } });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(table.objects.map(item => item.id)).toEqual(['1']);
    const retained = table.objects[0];

    const fetch = objectFetcher.fetch.bind(objectFetcher);
    const pages = vi.spyOn(objectFetcher, 'fetch');
    for (const ticket of allTickets.slice(2)) {
        pages.mockImplementationOnce(async (...args) => {
            const page = await fetch(...args);
            const patch = TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() });
            if (source === 'patched') {
                await manager.tickets.putPatch(patch);
                objectFetcher.onNewTicketPatches(table, [patch]);
            } else {
                const scanned = ticket.patch(patch);
                await tickets.putAll([scanned]);
                await objectFetcher.onNewTickets(table, [scanned]);
            }
            return page;
        });
    }

    table.setCollapsedFilter({ $not: completed }, { key: Prepared, closed: false });
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(table.errorState).toBeNull();
    expect(table.objects.map(item => item.id)).toEqual(['1', '2', '3']);
    expect(table.objects[0]).toBe(retained);
    expect(decodedIds()).toEqual(['1', '2', '3']);
});

it('opens a group without restarting for two scans during sorting before the page read', async () => {
    const { table, manager, store, order, decodedIds } = useCollapsedOrdersTest();
    const { Created, Prepared } = OrderStatus;
    await store.putAll([order(1, Created), order(2, Prepared), order(3, Prepared)]);
    const tickets = new WebshopTicketsStore({ database: manager.database });
    const incoming = ['2', '3'].map(orderId => TicketPrivate.create({ orderId, secret: 'ticket-' + orderId, index: 1, total: 1 }));
    await tickets.putAll(incoming);
    table.limit = 1;
    table.minimumLimit = 1;
    table.setCollapsedFilter({ $not: { status: { $eq: Prepared } } });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(table.objects.map(item => item.id)).toEqual(['1']);

    const sort = manager.orders.sortGroupedIds.bind(manager.orders);
    const pages = vi.spyOn(manager.orders, 'sortGroupedIds');
    for (const ticket of incoming) {
        pages.mockImplementationOnce(async (...args) => {
            const page = await sort(...args);
            ticket.scannedAt = new Date();
            await tickets.putAll([ticket]);
            return page;
        });
    }
    table.setCollapsedFilter(null, { key: Prepared, closed: false });
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(table.errorState).toBeNull();
    expect(table.objects.map(item => item.id)).toEqual(['1', '2', '3']);
    expect(table.objects.slice(1).map(item => item.tickets[0]?.scannedAt)).toEqual(incoming.map(ticket => ticket.scannedAt));
    expect(decodedIds()).toEqual(['1', '2', '3']);
});

it.each(['fetched', 'patched', 'new ticket'])('checks a local %s scan after reading an unfiltered page while opening a group', async (source) => {
    const ticket = TicketPrivate.create({ orderId: '2', secret: 'ticket', index: 1, total: 1 });
    const other = TicketPrivate.create({ orderId: '1', secret: 'other', index: 1, total: 1 });
    const { table, manager, objectFetcher, prepared, sync } = await useTicketReconnectTest(source === 'new ticket' ? other : ticket);
    table.setCollapsedFilter({ $not: prepared }, { key: OrderStatus.Prepared, closed: true });
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(table.objects.map(item => item.id)).toEqual(['1']);

    // Let the background sync deliver a scan while the decoded row is still outside the table.
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
    onTestFinished(() => now.mockRestore());
    const scannedAt = new Date();
    let startScan!: () => void;
    const pageRead = new Promise<void>((resolve) => {
        startScan = resolve;
    });
    sync.mockImplementationOnce(async () => {
        await pageRead;
        const patch = TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt });
        if (source === 'patched') {
            await manager.tickets.putPatch(patch);
        } else {
            const scanned = ticket.patch(patch);
            const tickets = new WebshopTicketsStore({ database: manager.database });
            await tickets.putAll([scanned]);
            await manager.tickets.eventBus.sendEvent('fetched', [scanned]);
            if (source === 'new ticket') {
                // A later unrelated write must not mask the first ticket for the pending row.
                other.scannedAt = scannedAt;
                await tickets.putAll([other]);
                await manager.tickets.eventBus.sendEvent('fetched', [other]);
            }
        }
    });
    const fetch = objectFetcher.fetch.bind(objectFetcher);
    vi.spyOn(objectFetcher, 'fetch').mockImplementationOnce(async (...args) => {
        const page = await fetch(...args);
        expect(page.results.map(item => item.ticketScanStatus)).toEqual(['none']);
        startScan();
        await sync.mock.results.at(-1)!.value;
        expect(table.objects.map(item => item.id)).toEqual(['1']);
        return page;
    });
    table.setCollapsedFilter(null, { key: OrderStatus.Prepared, closed: false });
    await waitForRows(table, () => table.objects.map(item => item.id), ['1', '2']);
    expect(sync).toHaveBeenCalledTimes(3);
    expect(table.objects[1].ticketScanStatus).toBe('all');
    expect(table.objects[1].ticketScannedAt).toEqual(scannedAt);
    expect(table.errorState).toBeNull();
});

it('applies a ticket-only reconnect to the retained group when collapsing mid-page', async () => {
    const ticket = TicketPrivate.create({ orderId: '1', secret: 'ticket', index: 1, total: 1 });
    const { table, decodedIds, reconnect } = await useTicketReconnectTest(ticket);
    const retained = table.objects[0];
    expect(retained.tickets).toHaveLength(1);
    expect(retained.ticketScanStatus).toBe('none');

    const scanned = ticket.clone();
    scanned.scannedAt = new Date();
    await reconnect(scanned);
    expect(table.objects[0]).toBe(retained);
    expect(decodedIds()).toEqual(['1', '2']);
    expect(retained.tickets).toHaveLength(1);
    expect(retained.ticketScanStatus).toBe('all');
    expect(retained.ticketScannedAt).toEqual(scanned.scannedAt);
});

it('recounts the filtered selection and hidden group when a ticket-only reconnect removes its only match', async () => {
    const ticket = TicketPrivate.create({ orderId: '2', secret: 'ticket', index: 1, total: 1 });
    const { table, prepared, reconnect } = await useTicketReconnectTest(ticket, true);
    const generation = table.groupCountGeneration;
    const selection = createApp({}).runWithContext(() => useTableSelection(
        { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(),
    ));
    selection.isAllSelected.value = true;
    expect(selection.getExpectedSelectionLength()).toBe(2);

    const scanned = ticket.clone();
    scanned.scannedAt = new Date();
    await reconnect(scanned);
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    expect(selection.getExpectedSelectionLength()).toBe(1);
    expect(table.groupCountGeneration).toBeGreaterThan(generation);
    expect(await table.fetchGroupCount(prepared, new AbortController().signal)).toBe(0);
    expect(table.visibleCount).toBe(1);
    expect(table.totalCount).toBe(2);
});

it('refreshes a hidden group and the filtered selection after an offline ticket scan', async () => {
    const ticket = TicketPrivate.create({ orderId: '2', secret: 'ticket', index: 1, total: 1 });
    const { table, manager, prepared, sync, objectFetcher } = await useTicketReconnectTest(ticket, true);
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.setCollapsedFilter({ $not: prepared }, { key: OrderStatus.Prepared, closed: true });
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(table.objects.map(item => item.id)).toEqual(['1']);

    const status = new Column<PrivateOrderWithTickets, OrderStatus>({ name: 'status', getValue: item => item.status });
    const column = getOrderListFields([status]).find(field => field.id === 'status')!;
    const grouping = { column, direction: SortItemDirection.ASC };
    let counts!: ReturnType<typeof useTableGroupCounts<PrivateOrderWithTickets>>;
    const app = createApp({
        setup() {
            counts = useTableGroupCounts(() => table, () => grouping);
            return () => null;
        },
    });
    app.mount(document.createElement('div'));
    onTestFinished(() => app.unmount());
    const selection = app.runWithContext(() => useTableSelection(
        { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(),
    ));
    selection.isAllSelected.value = true;
    await counts.requestGroupCount(OrderStatus.Prepared);
    expect(counts.groupCounts.get(OrderStatus.Prepared)).toBe(1);
    expect(selection.getExpectedSelectionLength()).toBe(2);

    await manager.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }));
    await counts.requestGroupCount(OrderStatus.Prepared);
    expect(counts.groupCounts.get(OrderStatus.Prepared)).toBe(0);
    await expect.poll(() => table.shown.totalFilteredCount).toBe(1);
    expect(selection.getExpectedSelectionLength()).toBe(1);
    await expect.poll(() => table.fetchingData).toBe(false);
    expect(table.objects.map(item => item.id)).toEqual(['1']);
    expect(table.visibleCount).toBe(1);
    expect(table.totalCount).toBe(2);
    expect(objectFetcher.isOffline).toBe(true);
});

it('updates the visible orders while a reload waits for the internet', async () => {
    const ticket = TicketPrivate.create({ orderId: '1', secret: 'ticket', index: 1, total: 1 });
    const { table, manager, order, sync, objectFetcher } = await useTicketReconnectTest(ticket);
    let finishSync!: () => void;
    sync.mockImplementation(() => new Promise(resolve => finishSync = resolve));
    table.reset(true, true);
    await expect.poll(() => objectFetcher.isWaitingForInternet).toBe(true);
    expect(table.objects).toEqual([]);
    const [first, second] = table.shown.objects;
    expect([first.id, second.id]).toEqual(['1', '2']);

    await manager.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }));
    expect(first.ticketScanStatus).toBe('all');
    const added = TicketPrivate.create({ orderId: '2', secret: 'other', index: 1, total: 1, scannedAt: new Date() });
    await manager.tickets.eventBus.sendEvent('fetched', [added]);
    expect(second.ticketScanStatus).toBe('all');
    objectFetcher.onOrdersChanged(table, [order(2, OrderStatus.Completed)]);
    expect(second.status).toBe(OrderStatus.Completed);
    expect(table.isReloading).toBe(true);

    objectFetcher.onOrdersDeleted(table, [order(2, OrderStatus.Deleted)]);
    expect(table.isReloading).toBe(true);
    expect(table.shown).toMatchObject({ objects: [first], totalFilteredCount: 1 });

    finishSync();
    await expect.poll(() => table.isReloading).toBe(false);
    expect(table.objects[0]).toBe(first);
});

it('keeps a pending offline undo when a ticket-only reconnect replays the original scan', async () => {
    const scanned = TicketPrivate.create({ orderId: '1', secret: 'ticket', index: 1, total: 1, scannedAt: new Date() });
    const { table, manager, decodedIds, reconnect } = await useTicketReconnectTest(scanned);
    const retained = table.objects[0];
    expect(retained.ticketScanStatus).toBe('all');
    await manager.tickets.putPatch(TicketPrivate.patch({ id: scanned.id, secret: scanned.secret, scannedAt: null, scannedBy: null }));
    expect(retained.ticketScanStatus).toBe('none');

    await reconnect(scanned);
    expect(table.objects[0]).toBe(retained);
    expect(decodedIds()).toEqual(['1', '2']);
    expect(retained.ticketScanStatus).toBe('none');
    expect(retained.ticketScannedAt).toBeNull();
});

async function useOpenSelectedOrder(enabled: boolean, amount = 0) {
    const { table, manager, store, order } = useCollapsedOrdersTest(enabled);
    const platform = Platform.create({});
    if (enabled) {
        platform.config.featureFlags.push('table-list-view');
    }
    const context = new SessionContext(null, platform);
    const webshop = PrivateWebshop.create({ id: manager.preview.id });
    webshop.meta.ticketType = WebshopTicketType.SingleTicket;
    manager.webshop = webshop;
    vi.spyOn(manager, 'loadWebshopIfNeeded').mockResolvedValue(webshop);
    vi.spyOn(manager.tickets, 'trySavePatches').mockResolvedValue();
    const download = vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const ticket = TicketPrivate.create({ orderId: '1', secret: 'ticket', index: 1, total: 1 });
    const selected = order(1, OrderStatus.Created);
    selected.data.administrationFee = amount;
    await store.putAll([selected]);
    await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
    await manager.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: new Date() }));
    if (enabled) {
        table.setCollapsedFilter({ $not: created });
    } else {
        table.reset();
    }
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    expect(table.objects).toHaveLength(enabled ? 0 : 1);
    const scope = effectScope();
    onTestFinished(() => scope.stop());
    const selection = scope.run(() => createApp({}).runWithContext(() => useTableSelection(
        { tableObjectFetcher: table, actions: [] }, ref(false), ref(true), vi.fn(),
    )))!;
    selection.isAllSelected.value = true;
    const action = new InMemoryTableAction<PrivateOrderWithTickets>({ singleSelection: true, handler: vi.fn() });
    const { items } = await action.getSelection(selection.buildSelectionObject(), {});
    expect(items).toHaveLength(1);
    const initialOrder = reactive(items[0]) as unknown as PrivateOrderWithTickets;
    const props = { initialOrder, webshopManager: manager, openTicketHandler: vi.fn() };
    const view = render(OrderView, {
        props,
        global: {
            provide: {
                $context: context,
                $organizationManager: new OrganizationManager(context),
                navigation_currentComponent: new ComponentWithProperties(OrderView, props),
                reactive_navigation_present: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $organization: null, formatPrice: Formatter.price.bind(Formatter) } as any },
            directives: { 'tooltip': {}, 'long-press': {} },
            stubs: { STNavigationBar: true, PriceBreakdownBox: true, EmailAddress: true },
        },
    });
    const status = () => view.container.querySelector('[data-testid=tickets-button] .st-definition-list-item-text')?.textContent?.trim();
    await expect.poll(() => download.mock.calls.length).toBe(1);
    await expect.poll(status).toBe($t('%V1'));
    return { manager, initialOrder, view, status, ticket, order };
}

it('shows a missing payment added to a selected hidden order without losing its pending scan', async () => {
    const { manager, initialOrder, view, status, ticket, order } = await useOpenSelectedOrder(true, 125_000);
    const payments = () => view.container.querySelectorAll('[data-testid=order-payment-row]');
    expect(payments()).toHaveLength(0);
    expect(initialOrder.openBalance).toBe(125_000);
    const paid = order(1, OrderStatus.Created);
    paid.data.administrationFee = 125_000;
    const payment = PrivatePayment.create({ method: PaymentMethod.PointOfSale, price: 125_000, status: PaymentStatus.Succeeded });
    paid.balanceItems = [BalanceItemWithPrivatePayments.create({
        payments: [BalanceItemPaymentWithPrivatePayment.create({ payment, price: payment.price })],
    })];
    paid.updatePricePaid();
    await manager.orders.eventBus.sendEvent('fetched', [order(2, OrderStatus.Prepared), paid]);
    await expect.poll(() => payments().length).toBe(1);
    expect(payments()[0].querySelector('.icon.hourglass')).toBeNull();
    expect(initialOrder.payments[0].id).toBe(payment.id);
    expect(initialOrder.pricePaid).toBe(125_000);
    expect(initialOrder.openBalance).toBe(0);
    expect(initialOrder.tickets.map(item => item.id)).toEqual([ticket.id]);
    expect(initialOrder.ticketScanStatus).toBe('all');
    expect(status()).toBe($t('%V1'));
});

it.each([true, false])('handles a delayed ticket update in order details after a pending scan (list enabled: %s)', async (enabled) => {
    const { manager, initialOrder, status, ticket } = await useOpenSelectedOrder(enabled);
    await manager.tickets.eventBus.sendEvent('fetched', [ticket]);
    expect(initialOrder.ticketScanStatus).toBe('all');
    await expect.poll(status).toBe($t('%V1'));
});

it('applies ticket updates in place without reloading a filtered table when the list flag is off', async () => {
    const { table, objectFetcher, store, order } = useCollapsedOrdersTest(false);
    await store.putAll([order(1, OrderStatus.Created)]);
    table.baseFilter = { ticketScanStatus: { $in: ['none'] } };
    table.reset();
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    await expect.poll(() => table.totalFilteredCount).toBe(1);
    const generation = table.groupCountGeneration;
    const original = table.objects[0];
    const fetch = vi.spyOn(objectFetcher, 'fetch');
    const ticket = TicketPrivate.create({ orderId: '1', secret: 'ticket', index: 1, total: 1, scannedAt: new Date() });
    await objectFetcher.onNewTickets(table, [ticket]);
    expect(table.groupCountGeneration).toBe(generation);
    expect(table.objects[0]).toBe(original);
    expect(original.ticketScanStatus).toBe('all');
    expect(fetch).not.toHaveBeenCalled();
});

it('refreshes rows and totals when a group heading alone reconnects and receives new orders', async () => {
    const { table, objectFetcher, store, manager, order, sync } = useCollapsedOrdersTest();
    await store.putAll([order(1, OrderStatus.Created), order(2, OrderStatus.Prepared)]);
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    expect(table.objects.map(item => item.id)).toEqual(['2']);
    await expect.poll(() => table.totalCount).toBe(2);
    expect(table.retryTimer).toBeNull();

    // WebshopOrdersView skips the event only if a pending reload will read the new rows.
    const fetch = vi.spyOn(objectFetcher, 'fetch');
    manager.orders.eventBus.addListener(table, 'fetched', () => {
        if (!objectFetcher.isWaitingForInternet) {
            table.reset(true, true);
        }
    });
    onTestFinished(() => manager.orders.eventBus.removeListener(table));
    sync.mockImplementationOnce(async () => {
        const added = [order(3, OrderStatus.Created), order(4, OrderStatus.Prepared)];
        await store.putAll(added);
        expect(fetch).not.toHaveBeenCalled();
        await manager.orders.eventBus.sendEvent('fetched', added);
    });

    expect(await table.fetchGroupCount(created, new AbortController().signal)).toBe(2);
    await waitForRows(table, () => table.objects.map(item => item.id), ['2', '4']);
    expect(table.visibleCount).toBe(2);
    await expect.poll(() => table.totalCount).toBe(4);
    expect(table.totalFilteredCount).toBe(4);
    expect(fetch).toHaveBeenCalledOnce();
    expect(sync).toHaveBeenCalledTimes(2);
});

it('waits for the same delayed sync for counts and rows when reconnecting after a zero visible count', async () => {
    const { store, order, table, sync, objectFetcher } = useCollapsedOrdersTest();
    await store.putAll([order(1, OrderStatus.Created)]);
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.searchQuery = '999';
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
        await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
        await vi.waitFor(() => expect(table.visibleCount).toBe(0));
        sync.mockImplementation(async () => {
            await new Promise(resolve => setTimeout(resolve, 1000));
            await store.putAll([order(999, OrderStatus.Prepared)]);
        });
        await vi.advanceTimersByTimeAsync(5000);
        // The retry reads the stored order version before starting the shared sync.
        await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(2));
        expect(objectFetcher.isWaitingForInternet).toBe(true);
        await vi.advanceTimersByTimeAsync(1000);
        await vi.waitFor(() => {
            expect(table.objects.map(item => item.id)).toEqual(['999']);
            expect(table.visibleCount).toBe(1);
            expect(table.totalFilteredCount).toBe(1);
            expect(table.totalCount).toBe(2);
        });
        expect(table.objectFetcher.isOffline).toBe(false);
        expect(objectFetcher.isWaitingForInternet).toBe(false);
        expect(sync).toHaveBeenCalledTimes(2);
        expect(table.retryTimer).toBeNull();
    } finally {
        vi.useRealTimers();
    }
});

it('allows an empty offline page when the only search match is collapsed', async () => {
    const { store, order, table, sync, decodedIds } = useCollapsedOrdersTest();
    await store.putAll([order(1, OrderStatus.Created), order(2, OrderStatus.Prepared)]);
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.searchQuery = '1';
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await table.fetchIfNeeded();
    expect(table.objects).toEqual([]);
    expect(table.retryTimer).toBeNull();
    expect(decodedIds()).toEqual([]);
});

it.each([true, false])('checks hidden ticket matches offline without decoding orders (match: %s)', { timeout: 60_000 }, async (match) => {
    const { store, order, manager, table, sync, decodedIds } = useCollapsedOrdersTest();
    await putInBatches(store, Array.from({ length: 10_000 }, (_, i) => order(i + 1, OrderStatus.Created)));
    if (match) {
        await new WebshopTicketsStore({ database: manager.database }).putAll([
            TicketPrivate.create({ orderId: '9999', secret: 'last', index: 1, total: 1, scannedAt: new Date() }),
        ]);
    }
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.baseFilter = { ticketScanStatus: { $in: ['all'] } };
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    if (match) {
        await table.fetchIfNeeded();
        await expect.poll(() => table.totalFilteredCount).toBe(1);
        expect(table.retryTimer).toBeNull();
    } else {
        await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
        expect(table.retryTimer).not.toBeNull();
    }
    expect(table.objects).toEqual([]);
    expect(decodedIds().length).toBe(0);
});

it('allows an empty first offline page when all cached orders are explicitly collapsed', async () => {
    const { store, order, table, sync, decodedIds } = useCollapsedOrdersTest();
    await store.putAll([order(1, OrderStatus.Created)]);
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    const request = new LimitedFilteredRequest({
        filter: mergeFilters([table.filter, { $not: created }]),
        sort: table.objectFetcher.extendSort!(table.sort),
        limit: 3,
    });
    const options = { uncollapsedQuery: new CountFilteredRequest({ filter: table.filter }), signal: new AbortController().signal };
    const page = await table.objectFetcher.fetch(request, options);
    expect(table.objectFetcher.isOffline).toBe(true);
    expect(page.results).toEqual([]);
    expect(decodedIds()).toEqual([]);
});

it.each([
    { listEnabled: true, cached: false },
    { listEnabled: false, cached: true },
])('retries an empty offline first page with listEnabled=$listEnabled and cached=$cached', async ({ listEnabled, cached }) => {
    const { store, order, table, sync } = useCollapsedOrdersTest(listEnabled);
    if (cached) {
        await store.putAll([order(1, OrderStatus.Created)]);
    }
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    table.setCollapsedFilter({ $not: created });
    table.currentEndIndex = 2;
    await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
    expect(table.retryTimer).not.toBeNull();
});
