import { PatchableArray, type PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import type { RequestBag } from '@stamhoofd/common-networking';
import { SimpleError } from '@stamhoofd/common-errors';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { LimitedFilteredRequest, OrderStatus, PrivateOrder, SortItemDirection } from '@stamhoofd/structures';
import { expect, it, onTestFinished, vi } from 'vitest';
import { WebshopManager } from './WebshopManager';
import { OrdersStore } from './repositories/WebshopOrdersRepo';
import { WebshopSettingsKeys, WebshopSettingsStore } from './repositories/WebshopSettingsStore';
import { WebshopTicketPatchesStore, WebshopTicketsStore } from './repositories/WebshopTicketsRepo';
import { getTicketOrder } from './tickets/getTicketOrder';
import { useTicketOrders, pause } from './webshopOrderTestHelpers';

it.each([true, false])('prioritizes access denial across verification batches (denial first: %s)', async (deniedFirst) => {
    const { manager, order, request } = await useTicketOrders();
    const rows = Array.from({ length: 26 }, (_, index) => order(index + 1));
    for (const row of rows) {
        const key = manager.database.databaseName + ':payment-refresh:' + row.id;
        await Storage.keyValue.setItem(key, crypto.randomUUID());
        onTestFinished(async () => {
            await Storage.keyValue.removeItem(key);
            await Storage.keyValue.removeItem(key + ':recovered');
        });
    }
    request.mockImplementation(async ({ path }: { path: string }) => ({
        data: path.endsWith('/count') ? { count: rows.length } : { results: rows, next: null },
    }));
    const denied = new SimpleError({ code: 'permission_denied', statusCode: 403, message: 'Access denied' });
    const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
    const many = vi.spyOn(manager.orders.apiClient, 'getByIds').mockRejectedValue(deniedFirst ? denied : offline);
    const one = vi.spyOn(manager.orders.apiClient, 'getById').mockRejectedValue(deniedFirst ? offline : denied);
    await expect(manager.orders.fetchAllUpdated()).rejects.toBe(denied);
    expect(many.mock.calls[0][0]).toHaveLength(25);
    expect(one).toHaveBeenCalledOnce();
});

it.each(['orders', 'tickets'])('handles a cancelled %s write while the second page is pending', async (part) => {
    const { manager, sync, request, order, ticket } = await useTicketOrders();
    const storage = pause();
    const writing = pause();
    const write = () => {
        writing.resume();
        return storage.pending;
    };
    const second = pause();
    const downloading = pause();
    const unhandled = vi.fn((event: PromiseRejectionEvent) => event.preventDefault());
    window.addEventListener('unhandledrejection', unhandled);
    onTestFinished(() => window.removeEventListener('unhandledrejection', unhandled));
    const store = part === 'tickets'
        ? vi.spyOn(WebshopTicketsStore.prototype, 'putAll').mockImplementationOnce(async (tickets) => {
                await write();
                return tickets;
            })
        : vi.spyOn(OrdersStore.prototype, 'putAll').mockImplementationOnce(write);
    onTestFinished(() => store.mockRestore());
    if (part === 'tickets') {
        vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
    } else {
        vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    }
    let first = true;
    request.mockImplementation(async ({ path }: { path: string }) => {
        if (path.endsWith('/count')) {
            return { data: { count: 2 } };
        }
        if (first) {
            first = false;
            return { data: { results: [part === 'tickets' ? ticket : order(3)], next: new LimitedFilteredRequest({ limit: 1 }) } };
        }
        downloading.resume();
        await second.pending;
        return { data: { results: [], next: null } };
    });
    sync.mockRestore();
    const result = manager.syncAll().catch((error: unknown) => error);
    await Promise.all([writing.pending, downloading.pending]);
    manager.closeDatabase();
    storage.resume();
    // Give the browser a task boundary to report an unobserved write rejection.
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    second.resume();
    expect(await result).toMatchObject({ name: 'AbortError' });
    expect(unhandled).not.toHaveBeenCalled();
});

it.each(['orders', 'tickets'])('stops loading the %s sync cursor on close and retries on reopening', async (part) => {
    const { manager, sync, request } = await useTicketOrders();
    vi.spyOn(part === 'orders' ? manager.tickets : manager.orders, 'fetchAllUpdated').mockResolvedValue();
    const cursor = part === 'orders' ? WebshopSettingsKeys.LastFetchedOrder : WebshopSettingsKeys.LastFetchedTicket;
    const get = manager.settings.get.bind(manager.settings);
    let reads = 0;
    vi.spyOn(manager.settings, 'get').mockImplementation(async (key) => {
        const value = await get(key);
        if (key === String(cursor) && ++reads === 1) {
            manager.closeDatabase();
        }
        return value;
    });
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    sync.mockRestore();
    await expect(manager.syncAll()).rejects.toMatchObject({ name: 'AbortError' });
    expect(open).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValue({ data: { results: [], next: null } });
    await manager.syncAll();
    expect(reads).toBe(2);
    expect(request).toHaveBeenCalledOnce();
});

it.each(['orders', 'tickets'])('does not reopen IndexedDB when closing while marking %s as synced', async (part) => {
    const { manager, sync, request } = await useTicketOrders();
    const pending = pause();
    const writing = pause();
    if (part === 'tickets') {
        vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
    } else {
        vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    }
    request.mockResolvedValue({ data: { results: [], next: null } });
    const set = manager.settings.set.bind(manager.settings);
    vi.spyOn(manager.settings, 'set').mockImplementation(async (key, value) => {
        await set(key, value);
        if (key === part + 'SyncCompleted' && value === true) {
            writing.resume();
            await pending.pending;
        }
    });
    sync.mockRestore();
    const result = manager.syncAll().catch((error: unknown) => error);
    await writing.pending;
    manager.closeDatabase();
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    pending.resume();
    const error = await result;
    expect(open).not.toHaveBeenCalled();
    expect(error).toMatchObject({ name: 'AbortError' });
});

it('cancels the payment verification request without cancelling another order read', async () => {
    const { manager, request, order, table, setTicketFilter } = await useTicketOrders();
    const key = manager.database.databaseName + ':payment-refresh:1';
    await Storage.keyValue.setItem(key, crypto.randomUUID());
    onTestFinished(() => Storage.keyValue.removeItem(key));
    setTicketFilter('none');
    const started = pause();
    const pending = pause();
    const controller = new AbortController();
    const cancelled = vi.fn();
    request.mockImplementation(async ({ bag, query }: { bag?: RequestBag; query: LimitedFilteredRequest }) => {
        const filter = query.filter;
        if (filter && typeof filter === 'object' && 'id' in filter && filter.id === '1') {
            if (bag) {
                vi.spyOn(bag, 'cancel').mockImplementation(cancelled);
            }
            started.resume();
            await pending.pending;
            return { data: { results: [order(1)] } };
        }
        await pending.pending;
        return { data: { results: [order(2)] } };
    });
    const independent = manager.orders.apiClient.getById('2');
    const count = table.fetchGroupCount({ status: OrderStatus.Created }, controller.signal);
    await started.pending;
    controller.abort();
    pending.resume();
    await expect(count).rejects.toMatchObject({ name: 'AbortError' });
    expect((await independent)?.id).toBe('2');
    expect(cancelled).toHaveBeenCalledOnce();
});

it('leaves recovered payments usable offline after cancelling a concurrent group count', async () => {
    const { table, manager, setTicketFilter, order } = await useTicketOrders();
    const ids = ['1', '2'];
    for (const id of ids) {
        const key = manager.database.databaseName + ':payment-refresh:' + id;
        await Storage.keyValue.setItem(key, crypto.randomUUID());
        onTestFinished(async () => {
            await Storage.keyValue.removeItem(key);
            await Storage.keyValue.removeItem(key + ':recovered');
        });
    }
    const controller = new AbortController();
    setTicketFilter('none');
    const second = new WebshopManager({} as SessionContext, manager.preview);
    const store = new OrdersStore({ database: manager.database });
    const verify = vi.spyOn(manager.orders.apiClient, 'getByIds').mockImplementationOnce(async () => {
        vi.spyOn(second.orders.apiClient, 'getByIds').mockResolvedValueOnce([order(1), order(2)]);
        await second.orders.refreshInvalidatedCandidates(new Set(ids));
        for (const id of ids) {
            expect(await store.paymentInvalidation(id)).toBeNull();
        }
        controller.abort();
        return [order(1), order(2)];
    });
    try {
        await expect(table.fetchGroupCount({ status: OrderStatus.Created }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
        expect(verify).toHaveBeenCalledOnce();
        for (const id of ids) {
            expect(await store.paymentInvalidation(id)).toBeNull();
            expect((await store.get(id))?.id).toBe(id);
        }
    } finally {
        second.database.close();
    }
});

it('keeps the payment marker when closing during a filtered group count recovery', async () => {
    const { table, manager, setTicketFilter, order } = await useTicketOrders();
    const key = manager.database.databaseName + ':payment-refresh:1';
    const marker = crypto.randomUUID();
    await Storage.keyValue.setItem(key, marker);
    onTestFinished(async () => {
        await Storage.keyValue.removeItem(key);
        await Storage.keyValue.removeItem(key + ':recovered');
    });
    const controller = new AbortController();
    setTicketFilter('none');
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
        controller.abort();
        table.destroy();
        manager.closeDatabase();
        return order(1);
    });
    const count = table.fetchGroupCount({ status: OrderStatus.Created }, controller.signal);
    await expect(count).rejects.toMatchObject({ name: 'AbortError' });
    expect(verify).toHaveBeenCalledExactlyOnceWith('1', controller.signal);
    expect(open).not.toHaveBeenCalled();
    expect(await new OrdersStore({ database: manager.database }).paymentInvalidation('1')).toBe(marker);
});

it.each(['tickets', 'patches'])('finishes reading %s in the original transaction when the webshop closes', async (part) => {
    const { manager, ticket } = await useTicketOrders();
    const db = await manager.database.get();
    const tx = db.transaction([WebshopTicketsStore.storeName, WebshopTicketPatchesStore.storeName], 'readonly');
    const apply = manager.tickets.withPendingPatches.bind(manager.tickets);
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    if (part === 'tickets') {
        manager.closeDatabase();
    } else {
        vi.spyOn(manager.tickets, 'withPendingPatches').mockImplementationOnce((tickets, transaction) => {
            manager.closeDatabase();
            return apply(tickets, transaction);
        });
    }
    const result = await manager.tickets.getForOrder(ticket.orderId, true, tx);
    expect(open).not.toHaveBeenCalled();
    expect(result.map(item => item.id)).toEqual([ticket.id]);
});

it('restarts an interrupted full sync without skipping orders cleared before cancellation', async () => {
    const { manager, orders, request, order } = await useTicketOrders();
    const state = manager.orders.apiClient.state;
    const controller = new AbortController();
    await state.setCursor(new Date(10_000), { isComplete: true });
    await state.setCompleted();
    request.mockImplementation(async ({ query }: { query: LimitedFilteredRequest }) => {
        const filter = query.filter;
        const incremental = filter !== null && typeof filter === 'object' && 'updatedAt' in filter;
        return { data: { results: incremental ? [] : [order(1), order(2)], next: null } };
    });
    const clear = OrdersStore.prototype.clear;
    const spy = vi.spyOn(OrdersStore.prototype, 'clear').mockImplementationOnce(async function (this: OrdersStore, ...args) {
        await clear.apply(this, args);
        controller.abort();
    });
    try {
        await expect(manager.orders.fetchAllUpdated({ isFetchAll: true, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
        spy.mockRestore();
    }
    expect(await orders.countAll()).toBe(0);
    expect(state.syncCursor).toBeNull();
    expect(state.hasCompletedSync).toBe(false);
    expect(state.lastUpdated).toBeNull();
    state.reset();
    await manager.orders.fetchAllUpdated();
    expect(request.mock.calls.at(-1)![0].query.filter.updatedAt).toBeUndefined();
    expect(await orders.countAll()).toBe(2);
    expect(state.hasCompletedSync).toBe(true);
});

it('does not recreate a recovered marker on closing during sync verification', async () => {
    const { manager, sync, request, order } = await useTicketOrders();
    const fresh = order(1);
    const key = manager.database.databaseName + ':payment-refresh:' + fresh.id;
    await Storage.keyValue.setItem(key, crypto.randomUUID());
    onTestFinished(async () => {
        await Storage.keyValue.removeItem(key);
        await Storage.keyValue.removeItem(key + ':recovered');
    });
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    request.mockImplementation(async ({ path }: { path: string }) => ({
        data: path.endsWith('/count') ? { count: 1 } : { results: [fresh], next: null },
    }));
    const second = new WebshopManager({} as SessionContext, manager.preview);
    const store = new OrdersStore({ database: second.database });
    vi.spyOn(second.orders.apiClient, 'getById').mockResolvedValueOnce(fresh.clone());
    const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
        await second.orders.fetchById(fresh.id);
        expect(await store.paymentInvalidation(fresh.id)).toBeNull();
        manager.closeDatabase();
        return fresh.clone();
    });
    sync.mockRestore();
    try {
        await expect(manager.syncAll()).rejects.toMatchObject({ name: 'AbortError' });
        expect(verify).toHaveBeenCalledOnce();
        expect(await store.paymentInvalidation(fresh.id)).toBeNull();
        expect((await store.get(fresh.id))?.id).toBe(fresh.id);
    } finally {
        second.database.close();
    }
});

it('leaves IndexedDB closed when another tab marks a payment during sync verification', async () => {
    const { manager, orders, sync, request, order } = await useTicketOrders();
    const fresh = order(1);
    const key = manager.database.databaseName + ':payment-refresh:' + fresh.id;
    const marker = crypto.randomUUID();
    onTestFinished(() => Storage.keyValue.removeItem(key));
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    request.mockImplementation(async ({ path }: { path: string }) => {
        if (path.endsWith('/count')) {
            return { data: { count: 1 } };
        }
        // A concurrent sync changed the order in the same second, without a payment marker.
        const concurrent = fresh.clone();
        concurrent.status = OrderStatus.Prepared;
        await orders.putAll([concurrent], { snapshot: await orders.paymentSnapshot() });
        return { data: { results: [fresh], next: null } };
    });
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
        await Storage.keyValue.setItem(key, marker);
        manager.closeDatabase();
        return fresh.clone();
    });
    sync.mockRestore();
    await expect(manager.syncAll()).rejects.toMatchObject({ name: 'AbortError' });
    expect(verify).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    expect(await Storage.keyValue.getItem(key)).toBe(marker);
});

it('does not reopen the database when a payment verification finishes after closing', async () => {
    const { manager, sync, request, order } = await useTicketOrders();
    await manager.orders.apiClient.state.setCompleted();
    const fresh = order(3);
    const key = manager.database.databaseName + ':payment-refresh:' + fresh.id;
    const marker = crypto.randomUUID();
    await Storage.keyValue.setItem(key, marker);
    onTestFinished(() => Storage.keyValue.removeItem(key));
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    request.mockImplementation(async ({ path }: { path: string }) => ({
        data: path.endsWith('/count') ? { count: 1 } : { results: [fresh], next: null },
    }));
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
        manager.closeDatabase();
        return fresh.clone();
    });
    sync.mockRestore();
    await expect(manager.syncAll()).rejects.toMatchObject({ name: 'AbortError' });
    expect(verify).toHaveBeenCalledExactlyOnceWith(fresh.id, expect.any(AbortSignal));
    expect(open).not.toHaveBeenCalled();
    expect(await Storage.keyValue.getItem(key)).toBe(marker);
    expect(await manager.settings.get(WebshopSettingsKeys.OrdersSyncCompleted)).toBe(false);
});

it('cancels pending counts even if both downloads have already finished', async () => {
    const { manager, sync, request, order, ticket } = await useTicketOrders();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => log.mockRestore());
    const pending = pause();
    const cancelled = vi.fn();
    const counts = new Set<string>();
    const pages = new Set<string>();
    request.mockImplementation(async ({ path, bag }: { path: string; bag?: RequestBag }) => {
        if (path.endsWith('/count')) {
            counts.add(path);
            if (bag) {
                vi.spyOn(bag, 'cancel').mockImplementation(cancelled);
            }
            await pending.pending;
            return { data: { count: 1 } };
        }
        if (pages.has(path)) {
            return { data: { results: [], next: null } };
        }
        pages.add(path);
        return { data: { results: path.endsWith('/orders') ? [order(3)] : [ticket], next: new LimitedFilteredRequest({ limit: 100 }) } };
    });
    sync.mockRestore();
    try {
        await manager.syncAll();
        expect(counts.size).toBe(2);
        manager.closeDatabase();
        expect(cancelled).toHaveBeenCalledTimes(2);
    } finally {
        pending.resume();
    }
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(log).not.toHaveBeenCalled();
});

it.each([false, true])('ignores successful order and ticket responses after closing the webshop during a retry (next page: %s)', async (paginated) => {
    const { table, manager, sync, setTicketFilter, request, order, ticket } = await useTicketOrders();
    const pending = pause();
    const downloading = pause();
    sync.mockRejectedValue(new SimpleError({ code: 'network_error', message: 'Offline' }));
    setTicketFilter('all');
    table.currentEndIndex = 9;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
        await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
        await vi.waitFor(() => expect(table.totalFilteredCount).toBe(0));
        const paths = new Set<string>();
        const cancelled = vi.fn();
        request.mockImplementation(async ({ path, bag }: { path: string; bag?: RequestBag }) => {
            if (bag) {
                vi.spyOn(bag, 'cancel').mockImplementation(cancelled);
            }
            if (path.endsWith('/count')) {
                return { data: { count: 1 } };
            }
            paths.add(path);
            if (paths.size === 2) {
                downloading.resume();
            }
            await pending.pending;
            return { data: { results: path.endsWith('/orders') ? [order(3)] : [ticket], next: paginated ? new LimitedFilteredRequest({ limit: 100 }) : null } };
        });
        sync.mockImplementation(WebshopManager.prototype.syncAll.bind(manager));
        const retry = vi.spyOn(table, 'fetchIfNeeded');
        await vi.advanceTimersByTimeAsync(5_000);
        await downloading.pending;
        table.destroy();
        manager.closeDatabase();
        expect(cancelled).toHaveBeenCalledTimes(2);
        const open = vi.spyOn(window.indexedDB, 'open');
        onTestFinished(() => open.mockRestore());
        request.mockClear();
        pending.resume();
        await retry.mock.results[0].value;
        expect(request).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
        expect(table.retryTimer).toBeNull();
    } finally {
        pending.resume();
        vi.useRealTimers();
    }
});

it('keeps IndexedDB closed when seating payment recovery finishes after closing', async () => {
    const { manager, order } = await useTicketOrders();
    const key = manager.database.databaseName + ':payment-refresh:1';
    await Storage.keyValue.setItem(key, crypto.randomUUID());
    onTestFinished(() => Storage.keyValue.removeItem(key));
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    const verify = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
        manager.closeDatabase();
        return order(1);
    });
    const read = manager.getAllOrdersWithPatchedTickets().catch((error: unknown) => error);
    expect.soft(await read).toMatchObject({ name: 'AbortError' });
    expect(verify).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
});

it('stops a direct order download when the webshop closes without an explicit signal', async () => {
    const { manager, request, order } = await useTicketOrders();
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    request.mockImplementationOnce(async () => {
        manager.closeDatabase();
        return { data: { results: [order(3)], next: null } };
    });
    const result = await manager.orders.fetchAllUpdated().catch((error: unknown) => error);
    expect.soft(result).toMatchObject({ name: 'AbortError' });
    expect(open).not.toHaveBeenCalled();
});

it.each([true, false])('[Regression] reconnects after the browser closed the IndexedDB connection (reported: %s)', async (reported) => {
    const { manager } = await useTicketOrders();
    const lost = await manager.database.get();
    lost.close();
    if (reported) {
        lost.dispatchEvent(new Event('close'));
    }

    await Promise.all([
        manager.assertCachedOrderAccess(manager.syncSignal),
        manager.assertCachedOrderAccess(manager.syncSignal),
    ]);
    expect(await manager.database.get()).not.toBe(lost);
    expect(await manager.orders.get('1')).toMatchObject({ number: 1 });
});

it('does not continue in an empty database after the browser removed the data', async () => {
    const { manager } = await useTicketOrders();
    const lost = await manager.database.get();
    lost.close();
    await new Promise((resolve, reject) => {
        const request = window.indexedDB.deleteDatabase(manager.database.databaseName);
        request.onsuccess = resolve;
        request.onerror = reject;
    });
    lost.dispatchEvent(new Event('close'));

    await expect(manager.assertCachedOrderAccess(manager.syncSignal)).rejects.toMatchObject({ code: 'not_supported' });
    await expect(manager.database.get()).rejects.toMatchObject({ code: 'not_supported' });
});

it('does not reopen the database for a setting that is read while the webshop closes', async () => {
    const { manager } = await useTicketOrders();
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    const reading = manager.settings.get(WebshopSettingsKeys.Webshop).catch((error: unknown) => error);
    manager.closeDatabase();
    expect(await reading).toMatchObject({ name: 'InvalidStateError' });
    expect(open).not.toHaveBeenCalled();
});

it('closes a pending first IndexedDB connection without losing the next connection', async () => {
    const { manager } = await useTicketOrders();
    const second = new WebshopManager({} as SessionContext, manager.preview);
    const open = vi.spyOn(window.indexedDB, 'open');
    const close = vi.spyOn(IDBDatabase.prototype, 'close');
    onTestFinished(() => {
        open.mockRestore();
        close.mockRestore();
        second.closeDatabase();
    });
    const first = second.database.get().catch((error: unknown) => error);
    second.closeDatabase();
    const current = await second.database.get();
    expect.soft(await first).toMatchObject({ name: 'AbortError' });
    expect.soft(open).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledOnce();
    expect(await second.database.get()).toBe(current);
});

it.each(['snapshot', 'page', 'notification'])('stops order sync during a payment marker read at %s', async (step) => {
    const { manager, request, order } = await useTicketOrders();
    const id = '1';
    const key = manager.database.databaseName + ':payment-refresh:' + id;
    const token = crypto.randomUUID();
    if (step === 'snapshot') {
        manager.database.setUnsavedPayments(id, { baseRevision: 0, token, payments: new Map() });
    }
    // Publish the key so the payment index checks it on the page and before notification.
    await Storage.keyValue.setItem(key, token);
    const get = Storage.keyValue.getItem.bind(Storage.keyValue);
    let reads = 0;
    const marker = vi.spyOn(Storage.keyValue, 'getItem').mockImplementation(async (name) => {
        if (name === key) {
            if (++reads === (step === 'notification' ? 2 : 1)) {
                manager.closeDatabase();
                return token;
            }
            return null;
        }
        return get(name);
    });
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(async () => {
        marker.mockRestore();
        open.mockRestore();
        manager.database.setUnsavedPayments(id, null);
        await Storage.keyValue.removeItem(key);
    });
    request.mockResolvedValue({ data: { results: [order(1)], next: null } });
    await expect(manager.orders.fetchAllUpdated()).rejects.toMatchObject({ name: 'AbortError' });
    expect(open).not.toHaveBeenCalled();
});

it.each(['scanner', 'stream'])('keeps IndexedDB closed during a local payment check in the %s', async (step) => {
    const { manager } = await useTicketOrders();
    const id = '1';
    const key = manager.database.databaseName + ':payment-refresh:' + id;
    if (step === 'stream') {
        manager.database.setUnsavedPayments(id, { baseRevision: 0, token: crypto.randomUUID(), payments: new Map() });
    } else {
        await Storage.keyValue.setItem(key, crypto.randomUUID());
        onTestFinished(() => Storage.keyValue.removeItem(key));
    }
    const signal = manager.syncSignal;
    const get = Storage.keyValue.getItem.bind(Storage.keyValue);
    const marker = vi.spyOn(Storage.keyValue, 'getItem').mockImplementation(async (name) => {
        if (name === (step === 'scanner' ? key : key + ':recovered')) {
            manager.closeDatabase();
            return null;
        }
        return get(name);
    });
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => {
        marker.mockRestore();
        open.mockRestore();
        manager.database.setUnsavedPayments(id, null);
    });
    const read = step === 'scanner'
        ? getTicketOrder(manager.orders, id, vi.fn(), signal)
        : manager.streamOrdersWithPatchedTickets({ callback: vi.fn(), signal });
    expect.soft(await read.catch((error: unknown) => error)).toMatchObject({ name: 'AbortError' });
    expect(open).not.toHaveBeenCalled();
});

it('preserves an offline scan when the webshop closes during a database upgrade', async () => {
    const { manager, ticket, scan } = await useTicketOrders();
    await scan(ticket, 'patched');
    const database = manager.database;
    const version = (await database.get()).version;
    database.close();
    const original = window.indexedDB.open.bind(window.indexedDB);
    const open = vi.spyOn(window.indexedDB, 'open').mockImplementationOnce(name => original(name, version + 1));
    const remove = vi.spyOn(window.indexedDB, 'deleteDatabase');
    onTestFinished(() => {
        open.mockRestore();
        remove.mockRestore();
    });
    const result = database.get().catch((error: unknown) => error);
    database.close();
    expect(await result).toMatchObject({ name: 'AbortError' });
    expect.soft(remove).not.toHaveBeenCalled();
    // Opening without a version waits for the previous request and exposes the surviving data.
    const current = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = original(database.databaseName);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    try {
        expect.soft(current.version).toBe(version);
        const transaction = current.transaction(WebshopTicketPatchesStore.storeName, 'readonly');
        const pending = new WebshopTicketPatchesStore({ database });
        expect((await pending.get(ticket.secret, transaction))?.scannedAt).toBeTruthy();
    } finally {
        current.close();
    }
});

it.each(['failed open', 'upgrade'])('removes the local data, including pending scans, after a %s', async (step) => {
    const { manager, preview, ticket, scan } = await useTicketOrders();
    await scan(ticket, 'patched');
    await manager.orders.apiClient.state.setCompleted();
    const version = (await manager.database.get()).version;
    manager.database.close();
    const original = window.indexedDB.open.bind(window.indexedDB);
    const open = vi.spyOn(window.indexedDB, 'open').mockImplementationOnce(name => original(name, step === 'upgrade' ? version + 1 : version - 1));
    onTestFinished(() => open.mockRestore());
    if (step === 'upgrade') {
        const database = await manager.database.get();
        expect(database.version).toBe(version + 1);
        expect(await new WebshopTicketPatchesStore({ database: manager.database }).getAll()).toEqual([]);
        return;
    }
    await expect(manager.database.get()).rejects.toMatchObject({ code: 'not_supported' });
    // The cursor in memory still counts as synced, so this manager may not fill a new database.
    await expect(manager.database.get()).rejects.toMatchObject({ code: 'not_supported' });
    expect(open).toHaveBeenCalledOnce();

    const reopened = new WebshopManager({ user: { id: 'scanner' } } as unknown as SessionContext, preview);
    onTestFinished(() => reopened.closeDatabase());
    expect(await new WebshopTicketPatchesStore({ database: reopened.database }).getAll()).toEqual([]);
    await reopened.orders.apiClient.state.load();
    expect(reopened.orders.hasCompletedSync).toBe(false);
});

it.each(['request', 'write'])('skips the ticket refresh after closing during a confirmed order %s', async (phase) => {
    const { manager, order, orders } = await useTicketOrders();
    const confirmed = order(1, OrderStatus.Prepared);
    const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
    patches.addPatch(PrivateOrder.patch({ id: confirmed.id, status: confirmed.status }));
    vi.spyOn(manager.orders.apiClient, 'putPatches').mockImplementationOnce(async () => {
        if (phase === 'request') {
            manager.closeDatabase();
        }
        return [confirmed];
    });
    const download = vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const put = OrdersStore.prototype.putAll;
    const write = vi.spyOn(OrdersStore.prototype, 'putAll').mockImplementationOnce(async function (this: OrdersStore, ...args) {
        await put.apply(this, args);
        if (phase === 'write') {
            manager.closeDatabase();
        }
    });
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => {
        write.mockRestore();
        open.mockRestore();
    });
    await expect(manager.orders.putPatches(patches)).resolves.toMatchObject([{ id: confirmed.id, status: confirmed.status }]);
    expect(download).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
    expect((await orders.get(confirmed.id))?.status).toBe(confirmed.status);
});

it.each(['request', 'verification'])('keeps the recovery marker when closing during an order PATCH %s', async (phase) => {
    const { manager, order, orders } = await useTicketOrders();
    const confirmed = order(1, OrderStatus.Prepared);
    const signal = manager.syncSignal;
    const patches: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
    patches.addPatch(PrivateOrder.patch({ id: confirmed.id, status: confirmed.status }));
    vi.spyOn(manager.orders.apiClient, 'putPatches').mockImplementationOnce(async () => {
        if (phase === 'request') {
            manager.closeDatabase();
        }
        return [confirmed];
    });
    const read = vi.spyOn(manager.orders.apiClient, 'getById').mockImplementationOnce(async () => {
        manager.closeDatabase();
        return confirmed.clone();
    });
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockResolvedValue();
    const write = vi.spyOn(OrdersStore.prototype, 'putAll').mockRejectedValueOnce(new Error('Write failed'));
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(async () => {
        open.mockRestore();
        write.mockRestore();
        const key = manager.database.databaseName + ':payment-refresh:' + confirmed.id;
        await Storage.keyValue.removeItem(key);
        await Storage.keyValue.removeItem(key + ':recovered');
        for (const token of Storage.keyValue.keysWithPrefix?.(key + ':pending:') ?? []) {
            await Storage.keyValue.removeItem(token);
        }
        manager.database.setUnsavedPayments(confirmed.id, null);
    });
    await expect(manager.orders.putPatches(patches)).resolves.toMatchObject([{ id: confirmed.id }]);
    if (phase === 'request') {
        expect(read).not.toHaveBeenCalled();
    } else {
        expect(read).toHaveBeenCalledExactlyOnceWith(confirmed.id, signal);
    }
    expect(open).not.toHaveBeenCalled();
    expect(await orders.paymentInvalidation(confirmed.id, undefined, 'storage-only')).toBeTruthy();
});

it.each(['orders', 'tickets'])('prioritizes denied access to %s over the other download going offline', async (part) => {
    const { manager, sync, table } = await useTicketOrders();
    sync.mockRestore();
    const denied = new SimpleError({ code: 'permission_denied', statusCode: 403, message: 'Access denied' });
    const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
    vi.spyOn(manager.orders, 'fetchAllUpdated').mockRejectedValue(part === 'orders' ? denied : offline);
    vi.spyOn(manager.tickets, 'fetchAllUpdated').mockRejectedValue(part === 'tickets' ? denied : offline);
    const read = vi.spyOn(manager, 'streamOrdersWithPatchedTickets');
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.currentEndIndex = 9;
    await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'permission_denied' });
    expect(read).not.toHaveBeenCalled();
    expect(table.objects).toEqual([]);
    expect(table.objectFetcher.isOffline).toBe(false);
});

it.each(['orders', 'tickets'] as const)('preserves a denied second page when storing the first %s page fails', async (part) => {
    const { manager, order, ticket, request } = await useTicketOrders();
    const denied = new SimpleError({ code: 'permission_denied', statusCode: 403, message: 'Access denied' });
    const writing = pause();
    const release = pause();
    const write = async () => {
        writing.resume();
        await release.pending;
        throw new SimpleError({ code: 'loading_failed', message: 'Storage failed' });
    };
    const storage = part === 'tickets'
        ? vi.spyOn(WebshopTicketsStore.prototype, 'putAll').mockImplementationOnce(write)
        : vi.spyOn(OrdersStore.prototype, 'putAll').mockImplementationOnce(write);
    onTestFinished(() => storage.mockRestore());
    let first = true;
    request.mockImplementation(async ({ path }: { path: string }) => {
        if (path.endsWith('/count')) {
            return { data: { count: 2 } };
        }
        if (first) {
            first = false;
            return { data: { results: [part === 'tickets' ? ticket : order(3)], next: new LimitedFilteredRequest({ limit: 1 }) } };
        }
        await writing.pending;
        release.resume();
        throw denied;
    });
    await expect(manager[part].fetchAllUpdated()).rejects.toBe(denied);
    expect(storage).toHaveBeenCalledOnce();
});

it.each([WebshopSettingsStore.storeName, WebshopTicketPatchesStore.storeName])('rejects a write aborted after put succeeded in %s', async (storeName) => {
    const { manager, scan, ticket } = await useTicketOrders();
    const original = IDBObjectStore.prototype.put;
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
        const request = original.apply(this, args);
        if (this.name === storeName) {
            request.addEventListener('success', () => this.transaction.abort());
        }
        return request;
    });
    onTestFinished(() => put.mockRestore());
    const write = vi.fn(() => storeName === WebshopSettingsStore.storeName
        ? manager.settings.set('orderAccessDenied:scanner', true)
        : scan(ticket, 'patched'));
    const result = write().catch((error: unknown) => error);
    await expect.poll(() => write.mock.settledResults[0]?.type).toBe('rejected');
    expect(await result).toBeInstanceOf(Error);
    expect(manager.tickets.trySavePatches).not.toHaveBeenCalled();
});

it.each(['corrupt', 'aborted'])('rejects a failed offline scan read and releases the writer (%s)', async (failure) => {
    const { manager, ticket, request } = await useTicketOrders();
    const db = await manager.database.get();
    const name = WebshopTicketPatchesStore.storeName;
    if (failure === 'corrupt') {
        const transaction = db.transaction(name, 'readwrite');
        transaction.objectStore(name).put({ secret: ticket.secret, scannedAt: 'corrupt' });
        await new Promise<void>((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error);
        });
    } else {
        const original = IDBObjectStore.prototype.getAll;
        const read = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (this: IDBObjectStore, ...args) {
            const result = original.apply(this, args);
            if (this.name === name) {
                result.addEventListener('success', () => this.transaction.abort());
            }
            return result;
        });
        onTestFinished(() => read.mockRestore());
    }
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    const save = vi.fn(() => manager.tickets.trySavePatches());
    const result = save().catch((error: unknown) => error);
    await expect.poll(() => save.mock.settledResults[0]?.type).toBe('rejected');
    expect(await result).toBeInstanceOf(Error);
    expect(request).not.toHaveBeenCalled();
    const locks = await navigator.locks.query();
    expect(locks.held?.some(lock => lock.name?.includes(manager.preview.id))).toBe(false);
});

it.each(['order', 'stream'])('rejects a corrupt ticket cursor with a valid order and secret (%s)', async (path) => {
    const { manager, ticket } = await useTicketOrders();
    const db = await manager.database.get();
    const name = WebshopTicketsStore.storeName;
    const transaction = db.transaction(name, 'readwrite');
    transaction.objectStore(name).put({ orderId: ticket.orderId, secret: ticket.secret });
    await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
    });
    const read = vi.fn(async () => path === 'order'
        ? manager.tickets.getForOrder(ticket.orderId)
        : manager.tickets.streamAll(vi.fn()));
    const result = read().catch((error: unknown) => error);
    await expect.poll(() => read.mock.settledResults[0]?.type).toBe('rejected');
    expect(await result).toBeInstanceOf(Error);
});

it.each(['tickets', 'patches'])('rejects errors from the ticket cursor callback (%s)', async (source) => {
    const { manager, scan, ticket } = await useTicketOrders();
    await scan(ticket, 'patched');
    const error = new Error('Failed to process ticket');
    const callback = () => {
        throw error;
    };
    const read = vi.fn(() => source === 'tickets' ? manager.tickets.streamAll(callback) : manager.tickets.streamAllPatches(callback));
    const result = read().catch((error: unknown) => error);
    await expect.poll(() => read.mock.settledResults[0]?.type).toBe('rejected');
    expect(await result).toBe(error);
});

it('rejects a ticket cursor aborted after its last result', async () => {
    const { manager } = await useTicketOrders();
    const original = IDBObjectStore.prototype.openCursor;
    const aborted = vi.fn();
    const cursor = vi.spyOn(IDBObjectStore.prototype, 'openCursor').mockImplementation(function (this: IDBObjectStore, ...args) {
        const request = original.apply(this, args);
        if (this.name === WebshopTicketsStore.storeName) {
            this.transaction.onabort = aborted;
            request.addEventListener('success', () => {
                if (!request.result) {
                    this.transaction.abort();
                }
            });
        }
        return request;
    });
    onTestFinished(() => cursor.mockRestore());
    await expect(manager.tickets.streamAll(vi.fn())).rejects.toBeInstanceOf(Error);
    expect(aborted).toHaveBeenCalledOnce();
});

it('waits for the webshop, but not forever', async () => {
    const { manager } = await useTicketOrders();
    const load = vi.spyOn(manager, 'loadWebshopIfNeeded').mockReturnValue(new Promise(() => {}));
    await manager.waitForWebshop(20);
    load.mockRejectedValue(new Error('No access'));
    await expect(manager.waitForWebshop(60_000)).rejects.toThrow('No access');
});
