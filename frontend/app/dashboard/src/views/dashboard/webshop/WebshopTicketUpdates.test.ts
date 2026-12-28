import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { OrderStatus, LimitedFilteredRequest, SortItemDirection, TicketPrivate, Version } from '@stamhoofd/structures';
import { expect, it, onTestFinished, vi } from 'vitest';
import { reactive } from 'vue';
import { WebshopManager } from './WebshopManager';
import { SharedSync } from './repositories/syncProgress';
import { WebshopSettingsKeys } from './repositories/WebshopSettingsStore';
import { WebshopTicketPatchesStore, WebshopTicketsStore } from './repositories/WebshopTicketsRepo';
import { useTicketOrders, useTicketTable, pause } from './webshopOrderTestHelpers';
import { waitForRows } from './webshopTableTestHelpers';

it('releases a completed reactive sync before waiting for idle', async () => {
    const sync = reactive(new SharedSync());
    await sync.run(async () => {});
    expect(sync.isRunning).toBe(false);
});

it('leaves IndexedDB closed when a listener closes the webshop after fetching an unknown ticket', async () => {
    const { manager, request } = await useTicketOrders();
    const ticket = TicketPrivate.create({ secret: 'unknown', orderId: '1', index: 1, total: 1 });
    request.mockResolvedValue({ data: { results: [ticket] } });
    const close = vi.fn(() => manager.closeDatabase());
    manager.tickets.eventBus.addListener(manager, 'fetched', close);
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    await expect(manager.tickets.fetchBySecret(ticket.secret)).rejects.toMatchObject({ name: 'AbortError' });
    expect(close).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
});

it.each([
    { source: 'PATCH', tied: false }, { source: 'download', tied: false },
    { source: 'PATCH', tied: true }, { source: 'download', tied: true },
])('preserves a newer scan from another tab when a late $source finishes (same second: $tied)', async ({ source, tied }) => {
    const { manager, ticket, request } = await useTicketOrders();
    const fresh = ticket.clone();
    fresh.scannedAt = new Date();
    fresh.updatedAt = new Date(ticket.updatedAt.getTime() + (tied ? 0 : 2_000));
    const second = new WebshopManager({} as SessionContext, manager.preview);
    const store = new WebshopTicketsStore({ database: second.database });
    const fetched = vi.fn();
    manager.tickets.eventBus.addListener(manager, 'fetched', fetched);
    request.mockImplementation(async ({ method, query }) => {
        if (query?.filter?.secret) {
            return { data: { results: [fresh] } };
        }
        await store.putAll([fresh], { source: await manager.settings.get<number>(WebshopSettingsKeys.TicketPatchRevision) });
        return { data: method === 'PATCH' ? [ticket] : { results: [ticket], next: null } };
    });
    try {
        if (source === 'PATCH') {
            await manager.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: null }));
            vi.mocked(manager.tickets.trySavePatches).mockRestore();
            await manager.tickets.trySavePatches();
        } else {
            await manager.tickets.fetchAllUpdated();
        }
        expect(request).toHaveBeenCalledTimes(tied ? 2 : 1);
        expect((await manager.tickets.get(ticket.secret))?.scannedAt).toEqual(fresh.scannedAt);
        expect(fetched).toHaveBeenCalledExactlyOnceWith([fresh], 'fetched');
    } finally {
        second.database.close();
    }
});

it.each([false, true])('refreshes visible counts after another tab stores a scan during a download (identical: %s)', async (identical) => {
    const { manager, table, ticket, request, setTicketFilter, counts } = await useTicketTable();
    setTicketFilter('none');
    table.setVisible(0, 9);
    await expect.poll(() => table.totalFilteredCount).toBe(2);
    await counts.requestGroupCount(OrderStatus.Created);
    expect(counts.groupCounts.get(OrderStatus.Created)).toBe(2);
    const fresh = ticket.clone();
    fresh.scannedAt = new Date();
    fresh.updatedAt = new Date(ticket.updatedAt.getTime() + 2_000);
    const second = new WebshopManager({} as SessionContext, manager.preview);
    try {
        request.mockImplementationOnce(async () => {
            await new WebshopTicketsStore({ database: second.database }).putAll([fresh]);
            return { data: { results: [identical ? fresh : ticket], next: null } };
        });
        await manager.tickets.fetchAllUpdated();
        await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
        await expect.poll(() => table.totalFilteredCount).toBe(1);
        await counts.requestGroupCount(OrderStatus.Created);
        expect(counts.groupCounts.get(OrderStatus.Created)).toBe(1);
    } finally {
        second.database.close();
    }
});

it('cancels the verification GET after a confirmed PATCH when the webshop closes', async () => {
    const { manager, ticket, request, scan } = await useTicketOrders();
    await scan(ticket, 'patched');
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    const confirmed = ticket.clone();
    confirmed.scannedAt = new Date();
    const cancel = vi.fn();
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    request.mockImplementation(async ({ method, bag }) => {
        if (method === 'PATCH') {
            await new WebshopTicketsStore({ database: manager.database }).putAll([ticket]);
            return { data: [confirmed] };
        }
        if (bag) {
            vi.spyOn(bag, 'cancel').mockImplementation(cancel);
        }
        manager.closeDatabase();
        return { data: { results: [confirmed] } };
    });
    await manager.tickets.trySavePatches();
    expect(request).toHaveBeenCalledTimes(2);
    expect.soft(cancel).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
});

it.each([1, 101])('keeps confirmed scans while checking %i same-second conflicts after a PATCH', async (size) => {
    const { manager, request } = await useTicketOrders();
    const stored = Array.from({ length: size }, (_, i) => TicketPrivate.create({ secret: 'conflict-' + i, orderId: '1', index: i + 1, total: size }));
    const scanned = stored.map((ticket) => {
        const copy = ticket.clone();
        copy.scannedAt = new Date();
        return copy;
    });
    const changes = scanned.map(ticket => TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: ticket.scannedAt }));
    await manager.tickets.putPatches(changes);
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    const store = new WebshopTicketsStore({ database: manager.database });
    const limits: number[] = [];
    request.mockImplementation(async ({ method, query }) => {
        if (method === 'PATCH') {
            await store.putAll(stored);
            return { data: scanned };
        }
        limits.push(query.limit);
        if (size === 1 || query.limit > 100) {
            throw new SimpleError({ code: 'network_error', message: 'Verification unavailable' });
        }
        const secret = query.filter.secret;
        const secrets = new Set(typeof secret === 'string' ? [secret] : secret.$in);
        return { data: { results: scanned.filter(ticket => secrets.has(ticket.secret)) } };
    });
    await manager.tickets.trySavePatches();
    expect(limits).toEqual(size === 1 ? [1] : [100, 1]);
    expect((await manager.tickets.get(stored[0].secret))?.scannedAt).toEqual(scanned[0].scannedAt);
    // Retrying after a failed verification must not replay the confirmed PATCH.
    await manager.tickets.trySavePatches();
    expect(request.mock.calls.filter(([options]) => options.method === 'PATCH')).toHaveLength(1);
});

it.each(['newer correction from another tab', 'close during direct ticket verification'])('protects the cache during verification (%s)', async (step) => {
    const { manager, ticket, request } = await useTicketOrders();
    const confirmed = ticket.clone();
    confirmed.scannedAt = new Date();
    const corrected = ticket.clone();
    corrected.updatedAt = new Date(confirmed.updatedAt.getTime() + 2_000);
    const store = new WebshopTicketsStore({ database: manager.database });
    const cancel = vi.fn();
    const started = pause();
    const pending = pause();
    request.mockImplementation(async ({ query, bag }) => {
        if (query?.filter?.secret) {
            if (bag) {
                vi.spyOn(bag, 'cancel').mockImplementation(cancel);
            }
            started.resume();
            await pending.pending;
            return { data: { results: [confirmed], next: null } };
        }
        await store.putAll([confirmed]);
        return { data: { results: [ticket], next: null } };
    });
    const download = manager.tickets.fetchAllUpdated();
    await started.pending;
    if (step === 'close during direct ticket verification') {
        manager.closeDatabase();
        const open = vi.spyOn(window.indexedDB, 'open');
        onTestFinished(() => open.mockRestore());
        pending.resume();
        await expect(download).rejects.toMatchObject({ name: 'AbortError' });
        expect(cancel).toHaveBeenCalledOnce();
        expect(open).not.toHaveBeenCalled();
        return;
    }
    const second = new WebshopManager({} as SessionContext, manager.preview);
    try {
        await new WebshopTicketsStore({ database: second.database }).putAll([corrected]);
    } finally {
        second.database.close();
        pending.resume();
    }
    await download;
    const saved = await manager.tickets.get(ticket.secret);
    expect(saved?.scannedAt).toBeNull();
    expect(saved?.updatedAt).toEqual(corrected.updatedAt);
});

it.each([false, true])('keeps a newer scan while verifying another ticket from the same page (failed: %s)', async (failed) => {
    const { manager, table, ticket, other, request, grouping } = await useTicketOrders();
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }], grouping);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    const store = new WebshopTicketsStore({ database: manager.database });
    const first = ticket.clone();
    first.scannedAt = new Date();
    const latest = other.clone();
    latest.scannedAt = new Date();
    const started = pause();
    const pending = pause();
    request.mockImplementation(async ({ path, query }) => {
        if (path.endsWith('/count')) {
            return { data: { count: 2 } };
        }
        if (query?.filter?.secret) {
            started.resume();
            await pending.pending;
            if (failed) {
                throw new Error('Verification unavailable');
            }
            return { data: { results: [first], next: null } };
        }
        await store.putAll([first]);
        return { data: { results: [ticket, other], next: null } };
    });
    const events: TicketPrivate[] = [];
    manager.tickets.eventBus.addListener(events, 'fetched', (tickets) => {
        events.push(...tickets);
    });
    onTestFinished(() => manager.tickets.eventBus.removeListener(events));
    const sync = manager.tickets.fetchAllUpdated();
    await started.pending;
    try {
        await store.putAll([latest]);
        await manager.tickets.eventBus.sendEvent('fetched', [latest]);
        events.length = 0;
    } finally {
        pending.resume();
    }
    if (failed) {
        await expect(sync).rejects.toThrow('Verification unavailable');
    } else {
        await sync;
    }
    expect(events.some(item => item.id === latest.id && !item.scannedAt)).toBe(false);
    expect(table.objects.find(order => order.id === other.orderId)?.tickets[0].scannedAt).toBeTruthy();
});

it.each([false, true])('verifies simultaneous ticket conflicts together (identical: %s)', async (identical) => {
    const { manager, ticket, other, request } = await useTicketOrders();
    const store = new WebshopTicketsStore({ database: manager.database });
    const confirmed = [ticket, other].map((item) => {
        const scanned = item.clone();
        scanned.scannedAt = new Date();
        return scanned;
    });
    const verify = vi.fn();
    request.mockImplementation(async ({ path, query }) => {
        if (path.endsWith('/count')) {
            return { data: { count: 2 } };
        }
        const secret = query?.filter?.secret;
        if (secret) {
            verify(secret);
            const results = typeof secret === 'string' ? confirmed.filter(item => item.secret === secret) : confirmed;
            return { data: { results, next: null } };
        }
        await store.putAll(confirmed);
        return { data: { results: identical ? confirmed : [ticket, other], next: null } };
    });
    await manager.tickets.fetchAllUpdated();
    if (identical) {
        expect(verify).not.toHaveBeenCalled();
    } else {
        expect(verify).toHaveBeenCalledExactlyOnceWith({ $in: [ticket.secret, other.secret] });
    }
    expect((await manager.tickets.get(ticket.secret))?.scannedAt).toBeTruthy();
    expect((await manager.tickets.get(other.secret))?.scannedAt).toBeTruthy();
});

it.each(['revision', 'request'])('cancels ticket verification on closing during an offline retry (%s)', async (step) => {
    const { manager, table, ticket, request, setTicketFilter, sync } = await useTicketOrders();
    const confirmed = ticket.clone();
    confirmed.scannedAt = new Date();
    const store = new WebshopTicketsStore({ database: manager.database });
    const pending = pause();
    const started = pause();
    const verify = vi.fn();
    const cancel = vi.fn();
    sync.mockRejectedValueOnce(new SimpleError({ code: 'network_error', message: 'Offline' }));
    setTicketFilter('all');
    table.currentEndIndex = 9;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
        await expect(table.fetchIfNeeded()).rejects.toMatchObject({ code: 'network_error' });
        await vi.waitFor(() => expect(table.totalFilteredCount).toBe(0));
        vi.spyOn(manager.orders, 'fetchAllUpdated').mockResolvedValue();
        request.mockImplementation(async ({ path, query, bag }) => {
            if (path.endsWith('/count')) {
                return { data: { count: 1 } };
            }
            if (query?.filter?.secret) {
                verify();
                if (bag) {
                    vi.spyOn(bag, 'cancel').mockImplementation(cancel);
                }
                started.resume();
                await pending.pending;
                return { data: { results: [confirmed], next: null } };
            }
            await store.putAll([confirmed]);
            if (step === 'revision') {
                const read = manager.settings.get.bind(manager.settings);
                vi.spyOn(manager.settings, 'get').mockImplementation(async (key) => {
                    const value = await read(key);
                    if (String(key) === String(WebshopSettingsKeys.TicketPatchRevision)) {
                        started.resume();
                        await pending.pending;
                    }
                    return value;
                });
            }
            return { data: { results: [ticket], next: null } };
        });
        sync.mockImplementation(WebshopManager.prototype.syncAll.bind(manager));
        const retry = vi.spyOn(table, 'fetchIfNeeded');
        await vi.advanceTimersByTimeAsync(5_000);
        await started.pending;
        table.destroy();
        manager.closeDatabase();
        const open = vi.spyOn(window.indexedDB, 'open');
        onTestFinished(() => open.mockRestore());
        pending.resume();
        await retry.mock.results[0].value;
        expect(open).not.toHaveBeenCalled();
        expect(verify).toHaveBeenCalledTimes(step === 'request' ? 1 : 0);
        expect(cancel).toHaveBeenCalledTimes(step === 'request' ? 1 : 0);
    } finally {
        pending.resume();
        vi.useRealTimers();
    }
});

it.each(['new page', 'same page', 'same second', 'verification failed'])('accepts a later server correction after a confirmed scan (%s)', async (timing) => {
    const { manager, ticket, other, request, scan } = await useTicketOrders();
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    const confirmed = ticket.clone();
    confirmed.scannedAt = new Date();
    const undone = ticket.clone();
    const tied = timing === 'same second' || timing === 'verification failed';
    undone.updatedAt = new Date(confirmed.updatedAt.getTime() + (tied ? 0 : 2_000));
    const later = other.clone();
    later.updatedAt = new Date(undone.updatedAt.getTime() + 2_000);
    const pending = new WebshopTicketPatchesStore({ database: manager.database });
    const verify = vi.fn();
    let first = true;
    let synced = false;
    request.mockImplementation(async ({ method, path, query }) => {
        if (method === 'PATCH') {
            return { data: [confirmed] };
        }
        if (path.endsWith('/count')) {
            return { data: { count: 3 } };
        }
        if (query?.filter?.secret) {
            verify(query.filter.secret);
            if (timing === 'verification failed') {
                throw new Error('Verification offline');
            }
            return { data: { results: [undone], next: null } };
        }
        if (synced) {
            return { data: { results: [], next: null } };
        }
        if (first) {
            first = false;
            await scan(ticket, 'patched');
            await expect.poll(() => pending.getAll()).toEqual([]);
            expect((await manager.tickets.get(ticket.secret, false))?.scannedAt).toBeTruthy();
            if (timing === 'new page') {
                return { data: { results: [other], next: new LimitedFilteredRequest({ limit: 2 }) } };
            }
        }
        return { data: { results: [undone, later], next: null } };
    });
    if (timing === 'verification failed') {
        await expect(manager.tickets.fetchAllUpdated()).rejects.toThrow('Verification offline');
        expect(await manager.settings.get(WebshopSettingsKeys.LastFetchedTicket)).toBeFalsy();
        expect((await manager.tickets.get(ticket.secret))?.scannedAt).toBeTruthy();
    }
    await manager.tickets.fetchAllUpdated();
    synced = true;
    await manager.tickets.fetchAllUpdated();
    expect(verify).toHaveBeenCalledTimes(tied ? 1 : 0);
    expect((await manager.tickets.get(ticket.secret))?.scannedAt).toBeNull();
    expect((await manager.tickets.get(other.secret))?.updatedAt).toEqual(later.updatedAt);
});

it.each([false, true])('keeps a confirmed scan when an older ticket download completes afterwards (other scan: %s)', async (mixed) => {
    const { manager, table, sync, ticket, other, request, scan, setTicketFilter } = await useTicketOrders();
    setTicketFilter('none');
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    const started = pause();
    const download = pause();
    const patch = pause();
    const confirmed = ticket.clone();
    confirmed.scannedAt = new Date();
    confirmed.updatedAt = new Date(ticket.updatedAt.getTime() + 2_000);
    const remote = other.clone();
    remote.scannedAt = new Date();
    request.mockImplementation(async ({ method, path }) => {
        if (method === 'PATCH') {
            await patch.pending;
            return { data: [confirmed] };
        }
        if (path.endsWith('/count')) {
            return { data: { count: 1 } };
        }
        started.resume();
        await download.pending;
        return { data: { results: mixed ? [ticket, remote] : [ticket], next: null } };
    });
    sync.mockImplementationOnce(() => manager.tickets.fetchAllUpdated());
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_001);
    onTestFinished(() => now.mockRestore());
    const pending = new WebshopTicketPatchesStore({ database: manager.database });
    try {
        await scan(ticket, 'patched');
        await started.pending;
        await waitForRows(table, () => table.objects.map(item => item.id), ['2']);
        patch.resume();
        await expect.poll(async () => (await manager.tickets.get(ticket.secret, false))?.scannedAt).toBeTruthy();
        await expect.poll(() => pending.getAll()).toEqual([]);
        expect(table.objects.map(item => item.id)).toEqual(['2']);
    } finally {
        patch.resume();
        download.resume();
    }
    await sync.mock.results.at(-1)!.value;
    expect((await manager.tickets.get(ticket.secret))?.scannedAt).toBeTruthy();
    expect(!!(await manager.tickets.get(other.secret))?.scannedAt).toBe(mixed);
    await expect.poll(() => table.totalFilteredCount).toBe(mixed ? 0 : 1);
    await waitForRows(table, () => table.objects.map(item => item.id), mixed ? [] : ['2']);
});

it.each(['request', 'write'])('does not resend a confirmed scan after closing during the PATCH %s', async (step) => {
    const { manager, ticket, request, scan } = await useTicketOrders();
    await scan(ticket, 'patched');
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    const confirmed = (await manager.tickets.get(ticket.secret))!;
    const open = vi.spyOn(window.indexedDB, 'open');
    onTestFinished(() => open.mockRestore());
    const put = WebshopTicketsStore.prototype.putAll;
    const write = vi.spyOn(WebshopTicketsStore.prototype, 'putAll').mockImplementationOnce(async function (this: WebshopTicketsStore, ...args) {
        const accepted = await put.apply(this, args);
        if (step === 'write') {
            manager.closeDatabase();
        }
        return accepted;
    });
    onTestFinished(() => write.mockRestore());
    request.mockImplementation(async () => {
        if (step === 'request') {
            manager.closeDatabase();
        }
        return { data: [confirmed] };
    });
    await manager.tickets.trySavePatches();
    expect(open).not.toHaveBeenCalled();
    const pending = new WebshopTicketPatchesStore({ database: manager.database });
    expect.soft(await pending.getAll()).toEqual([]);
    expect.soft((await manager.tickets.get(ticket.secret, false))?.scannedAt).toEqual(confirmed.scannedAt);
    await manager.tickets.trySavePatches();
    expect(request).toHaveBeenCalledOnce();
});

it('stores a pending scan as the plain patch, and sends the scans of an older release and another account', async () => {
    const { manager, preview, ticket, other, request } = await useTicketOrders();
    const [scan, olderScan] = [ticket, other].map(({ id, secret }) => TicketPrivate.patch({ id, secret, scannedAt: new Date() }));
    await manager.tickets.putPatch(scan);
    const transaction = (await manager.database.get()).transaction(WebshopTicketPatchesStore.storeName, 'readwrite');
    const store = transaction.objectStore(WebshopTicketPatchesStore.storeName);
    const [keys, records] = [store.getAllKeys(), store.getAll()];
    store.put(olderScan.encode({ version: Version }));
    await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
    });
    expect(keys.result).toEqual([ticket.secret]);
    expect(records.result).toEqual([scan.encode({ version: Version })]);

    const second = new WebshopManager({
        user: { id: 'other-scanner' },
        auth: { canAccessWebshop: () => true, canAccessWebshopTickets: () => true },
        authenticatedServer: { request },
    } as unknown as SessionContext, preview);
    onTestFinished(() => second.closeDatabase());
    expect((await second.tickets.get(ticket.secret))?.scannedAt).toEqual(scan.scannedAt);
    request.mockResolvedValue({ data: [ticket.patch(scan), other.patch(olderScan)] });
    await second.tickets.trySavePatches();
    expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ method: 'PATCH', body: [scan, olderScan] }));
    expect(await new WebshopTicketPatchesStore({ database: manager.database }).getAll()).toEqual([]);
});

it.each(['scanner', 'detail'])('reads a scan consistently across a concurrent confirmation in the %s', async (step) => {
    const { manager, ticket, scan } = await useTicketOrders();
    await scan(ticket, 'patched');
    const db = await manager.database.get();
    const patches = await new WebshopTicketPatchesStore({ database: manager.database }).getAll();
    const confirmed = (await manager.tickets.get(ticket.secret))!;
    const store = new WebshopTicketsStore({ database: manager.database });
    const transaction = db.transaction.bind(db);
    let write: Promise<TicketPrivate[]> | undefined;
    const start = vi.spyOn(db, 'transaction').mockImplementationOnce((...args) => {
        const read = transaction(...args);
        // Queue the confirmation immediately after the ticket read, before any separate patch read.
        write = store.putAll([confirmed], { confirmation: { db, patches } });
        return read;
    });
    onTestFinished(() => start.mockRestore());
    const read = step === 'scanner'
        ? await manager.tickets.get(ticket.secret)
        : (await manager.tickets.getForOrder(ticket.orderId))[0];
    expect(write).toBeDefined();
    await write;
    expect(read?.scannedAt).toEqual(confirmed.scannedAt);
});

it.each([false, true])('keeps the pending scan in a visible column after a late download (list enabled: %s)', async (enabled) => {
    const { manager, table, ticket, scan } = await useTicketOrders(enabled);
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    await scan(ticket, 'patched');
    const scannedAt = table.objects[0].ticketScannedAt;
    expect(scannedAt).toBeTruthy();
    await manager.tickets.eventBus.sendEvent('fetched', [ticket]);
    expect(table.objects[0].ticketScannedAt).toEqual(scannedAt);
    expect(table.objects[0].ticketScanStatus).toBe('all');
});

it.each([false, true])('retries an offline scan on the next successful sync (only PATCH failed: %s)', async (patchOnly) => {
    const { manager, ticket, request, table, sync, scan } = await useTicketOrders();
    const offline = new SimpleError({ code: 'network_error', message: 'Offline' });
    if (!patchOnly) {
        sync.mockRejectedValueOnce(offline);
    }
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    expect(table.objectFetcher.isOffline).toBe(!patchOnly);
    await scan(ticket, 'patched');
    const confirmed = (await manager.tickets.get(ticket.secret))!;
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    request.mockRejectedValueOnce(offline).mockResolvedValueOnce({ data: [confirmed] });
    await manager.tickets.trySavePatches();
    const pending = new WebshopTicketPatchesStore({ database: manager.database });
    expect(await pending.getAll()).toHaveLength(1);
    table.objectFetcher.prepareOnlineRetry!();
    table.setSearchQuery('Anne');
    table.delayFetchUntil = null;
    await table.fetchIfNeeded();
    await expect.poll(() => sync.mock.calls.length).toBe(2);
    await expect.poll(() => table.objectFetcher.isOffline).toBe(false);
    await expect.poll(() => pending.getAll()).toHaveLength(0);
    expect(request.mock.calls.map(([options]) => options.method)).toEqual(['PATCH', 'PATCH']);
    expect((await manager.tickets.get(ticket.secret, false))?.scannedAt).toEqual(confirmed.scannedAt);
});

it.each([true, false])('serializes a delayed scan and a correction from another tab on the server (Web Locks: %s)', async (webLocks) => {
    let blocked = false;
    if (!webLocks) {
        vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: undefined } }));
        const open = indexedDB.open.bind(indexedDB);
        const requests = vi.spyOn(indexedDB, 'open').mockImplementation((name, version) => {
            const request = open(name, version);
            request.addEventListener('blocked', () => {
                blocked = true;
            });
            return request;
        });
        onTestFinished(() => {
            requests.mockRestore();
            vi.unstubAllGlobals();
        });
    }
    const { manager, ticket, request, scan } = await useTicketOrders();
    const second = new WebshopManager({
        user: { id: manager.database.userId },
        auth: { canAccessWebshop: () => true, canAccessWebshopTickets: () => true },
        authenticatedServer: { request },
    } as unknown as SessionContext, manager.preview);
    const pending = new WebshopTicketPatchesStore({ database: second.database });
    const first = pause();
    const applied: boolean[] = [];
    request.mockImplementation(async ({ body }) => {
        if (body[0].scannedAt) {
            await first.pending;
        }
        const updated = ticket.patch(body[0]);
        applied.push(!!updated.scannedAt);
        updated.updatedAt = new Date(ticket.updatedAt.getTime() + applied.length * 1000);
        return { data: [updated] };
    });
    await scan(ticket, 'patched');
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    const sending = manager.tickets.trySavePatches();
    let correcting: Promise<void> | undefined;
    try {
        await expect.poll(() => request.mock.calls.length).toBe(1);
        await pending.putAll([TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: null })]);
        correcting = second.tickets.trySavePatches();
        // Wait until the second tab either reaches the server or waits for the first tab.
        await expect.poll(async () => applied.length > 0 || (webLocks ? (await navigator.locks.query()).pending?.some(lock => lock.name?.includes(manager.preview.id)) : blocked)).toBe(true);
        expect.soft(applied).toEqual([]);
        first.resume();
        await Promise.all([sending, correcting]);
        expect(applied).toEqual([true, false]);
        expect(await pending.getAll()).toEqual([]);
        expect((await second.tickets.get(ticket.secret))?.scannedAt).toBeNull();
    } finally {
        first.resume();
        await Promise.allSettled([sending, correcting]);
        second.closeDatabase();
    }
});

it.each(['no overlap', 'old download', 'verification offline', 'newer correction'])('does not replay a successful scan after a mixed batch reported a missing ticket (%s)', async (scenario) => {
    const { manager, ticket, other, request } = await useTicketOrders();
    const scannedAt = new Date();
    const patches = [ticket, other].map(value => TicketPrivate.patch({ id: value.id, secret: value.secret, scannedAt }));
    await manager.tickets.putPatches(patches);
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    const missing = new SimpleErrors(new SimpleError({ code: 'ticket_not_found', field: other.id, message: 'Missing ticket' }));
    const saved = ticket.patch(patches[0]);
    const corrected = ticket.clone();
    corrected.updatedAt = new Date(saved.updatedAt.getTime() + 2_000);
    const store = new WebshopTicketsStore({ database: manager.database });
    request.mockImplementationOnce(async () => {
        if (scenario !== 'no overlap') {
            await store.putAll([ticket]);
        }
        throw missing;
    }).mockImplementation(async () => {
        if (scenario === 'verification offline') {
            throw new SimpleError({ code: 'network_error', message: 'Offline' });
        }
        return { data: { results: [scenario === 'newer correction' ? corrected : saved], next: null } };
    });
    await expect(manager.tickets.trySavePatches()).rejects.toBe(missing);
    expect.soft((await manager.tickets.get(ticket.secret))?.scannedAt).toEqual(scenario === 'newer correction' ? null : scannedAt);
    expect.soft(request.mock.calls.map(([options]) => options.method)).toEqual(scenario === 'no overlap' ? ['PATCH'] : ['PATCH', 'GET']);
    await store.putAll([corrected]);
    await manager.tickets.trySavePatches();
    expect(request.mock.calls.filter(([options]) => options.method === 'PATCH')).toHaveLength(1);
    expect((await manager.tickets.get(ticket.secret))?.scannedAt).toBeNull();
});

it.each([false, true])('removes a rejected ticket from the cache and open orders (mixed: %s)', async (mixed) => {
    const { manager, ticket, other, request, table } = await useTicketOrders();
    table.setSort([{ key: 'number', order: SortItemDirection.ASC }]);
    table.delayFetchUntil = null;
    table.setVisible(0, 9);
    await waitForRows(table, () => table.objects.length, 2);
    const loaded = table.objects.find(order => order.id === other.orderId)!;
    expect(loaded.tickets).toHaveLength(1);
    const patches = (mixed ? [ticket, other] : [other]).map(value => TicketPrivate.patch({ id: value.id, secret: value.secret, scannedAt: new Date() }));
    await manager.tickets.putPatches(patches);
    expect(loaded.tickets[0].scannedAt).toEqual(patches.at(-1)!.scannedAt);
    vi.mocked(manager.tickets.trySavePatches).mockRestore();
    const missing = new SimpleErrors(new SimpleError({ code: 'ticket_not_found', field: other.id, message: 'Missing ticket' }));
    request.mockRejectedValueOnce(missing);
    await expect(manager.tickets.trySavePatches()).rejects.toBe(missing);
    expect.soft(await manager.tickets.get(other.secret)).toBeUndefined();
    expect(loaded.tickets).toHaveLength(0);
    expect((await manager.tickets.get(ticket.secret))?.scannedAt).toEqual(mixed ? patches[0].scannedAt : null);
});

it.each([
    { stored: '2026-12-01T20:00:00.000Z', allowed: true },
    { stored: '2026-12-01T20:00:03.000Z', allowed: false },
])('[Regression] only undoes the scan that was opened, although the server drops its milliseconds (stored: $stored)', async ({ stored, allowed }) => {
    const { manager, ticket } = await useTicketOrders();
    const synced = ticket.clone();
    synced.scannedAt = new Date(stored);
    await new WebshopTicketsStore({ database: manager.database }).putAll([synced]);

    const undo = manager.tickets.putPatch(TicketPrivate.patch({ id: ticket.id, secret: ticket.secret, scannedAt: null }), new Date('2026-12-01T20:00:00.700Z'));
    if (allowed) {
        await undo;
    } else {
        await expect(undo).rejects.toMatchObject({ code: 'ticket_scan_changed' });
    }
    expect((await manager.tickets.get(ticket.secret))?.scannedAt).toEqual(allowed ? null : synced.scannedAt);
});
