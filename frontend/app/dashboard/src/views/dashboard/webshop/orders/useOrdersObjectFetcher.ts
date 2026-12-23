import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SimpleError, type SimpleErrors } from '@stamhoofd/common-errors';
import type { ObjectFetcher, SelectionVersionCheck } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import type { TableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher';
import type { CountFilteredRequest, PrivateOrder, PrivateOrderWithTickets, SortItem, SortList, StamhoofdFilter, TicketPrivate } from '@stamhoofd/structures';
import { assertSort, getOrderSearchFilter, getSortFilter, LimitedFilteredRequest, mergeFilters, SortItemDirection } from '@stamhoofd/structures';
import { parsePhoneNumber } from 'libphonenumber-js/max';
import { reactive, toRaw } from 'vue';
import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { filterNeedsTickets } from '../orderTicketFilters';
import type { OrderSortItem } from '../ordersIndexedDBSorters';
import { getExactIndexLookup, getFilterConjuncts, getGroupIndexLookup, getOrderIdFilter, getOrderIndexKey, OrderIndexedDBIndex, ordersIndexedDBSorters, splitIndexFilter } from '../ordersIndexedDBSorters';
import type { WebshopManager } from '../WebshopManager';
import { isSyncAccessDenied, isSyncCancelled, syncFailureKind } from '../repositories/syncProgress';
import { WebshopSettingsKeys } from '../repositories/WebshopSettingsStore';
import { OrderRequiredFilterHelper } from './OrderRequiredFilterHelper';

/**
 * Where to continue for a next request that fetch returned: by its identity, so tables and exports that fetch at the same
 * time each continue their own pages.
 */
const resumeStates = new WeakMap<LimitedFilteredRequest, {
    /**
     * The sort index key of the last order of the previous page: the next page continues after it, also when other tabs
     * changed the stored orders in between.
     */
    indexKeyToResumeAfter: IDBValidKey | null;
    bulk?: { ids: string[]; idOffset: number };
}>();

type ObjectType = PrivateOrderWithTickets;
type CountOptions = NonNullable<Parameters<ObjectFetcher<ObjectType>['fetchCount']>[1]>;

function groupedSort(list: SortList): OrderSortItem[] {
    const [group, row, id] = list;
    if (!groupKeys.has(group.key) || row.key === 'id' || !ordersIndexedDBSorters.has(row.key) || id.key !== 'id') {
        throw new Error('Invalid grouped order sort');
    }
    return list as OrderSortItem[];
}

const groupKeys = new Set<string>([
    OrderIndexedDBIndex.Status,
    OrderIndexedDBIndex.CheckoutMethod,
    OrderIndexedDBIndex.TimeSlotTime,
    OrderIndexedDBIndex.PaymentMethod,
]);

function extendSort(list: SortList, grouped: boolean): SortList {
    if (grouped && list.length === 2 && list[1].key !== 'id') {
        // Keep both fields even when equal: a single field still uses the legacy cursor.
        const row = list[0].key === list[1].key ? list[0] : list[1];
        return [...list, { key: 'id', order: row.order }];
    }

    /**
     * IndexedDB does first sort on the index of the cursor and next on the id.
     * Because of this we always have to sort on id, with the same direction/order as the first sort item.
     */
    const order = list[0]?.order ?? SortItemDirection.ASC;
    return assertSort(list, [{ key: 'id', order }]);
}

/**
 * The keys this builds (number, email, phone, name) can all be filtered on the stored index values.
 */
function searchToFilter(search: string | null): StamhoofdFilter | null {
    return getOrderSearchFilter(search, parsePhoneNumber);
}

export function getOrderQueryFilter(data: CountFilteredRequest) {
    return mergeFilters([data.filter, searchToFilter(data.search)]);
}

/**
 * The key of the order in the sort index, as OrdersStore.sortIds expects it.
 */
function getSortIndexKey(order: PrivateOrderWithTickets, sortItem: SortItem & { key: OrderIndexedDBIndex | 'id' }): IDBValidKey | null {
    const value = getOrderIndexKey(order, sortItem.key);
    if (value === null || sortItem.key === 'id') {
        return value;
    }
    return [value, order.id];
}

type OrdersObjectFetcher = ObjectFetcher<ObjectType> & {
    reset: () => void;
    isWaitingForInternet: boolean;
    onNewTickets: (table: TableObjectFetcher<ObjectType>, tickets: TicketPrivate[]) => Promise<void>;
    onNewTicketPatches: (table: TableObjectFetcher<ObjectType>, patches: AutoEncoderPatchType<TicketPrivate>[]) => void;
    onAccessDenied: (table: TableObjectFetcher<ObjectType>) => void;
    onOrdersChanged: (table: TableObjectFetcher<ObjectType>, updated?: PrivateOrder[]) => void;
};

export function useOrdersObjectFetcher(manager: WebshopManager, overrides?: Partial<ObjectFetcher<ObjectType>>, featureEnabled = useFeatureFlag()): OrdersObjectFetcher {
    // A verified change can bring an order into a status filter. Only the ID selection is stable.
    async function refreshBeforeFiltering(indexFilter: StamhoofdFilter | null, signal?: AbortSignal) {
        await manager.orders.refreshBeforeFiltering(getOrderIdFilter(indexFilter), signal);
    }

    // Both counts and all pages share a signal until the table resets. Start tracking each
    // store before the first read that depends on it, including the unfiltered count.
    const versions = new WeakMap<AbortSignal, { orders: Promise<string>; tickets?: Promise<string | undefined> }>();
    const ticketMatches = new WeakMap<AbortSignal, { key: string; indexFilter: StamhoofdFilter | null; ticketFilter: StamhoofdFilter; result: Promise<Set<string>>; ids?: ReadonlySet<string> }>();
    let total: { orders?: string; count: number } | undefined;

    async function readVersion(signal: AbortSignal | undefined, needsTickets: boolean) {
        let version = signal && versions.get(signal);
        if (!version) {
            version = { orders: manager.orders.getChangeToken() };
            if (signal) {
                versions.set(signal, version);
            }
        }
        if (needsTickets) {
            version.tickets ??= manager.tickets.getChangeToken(true);
        }
        try {
            const [orders, tickets] = await Promise.all([version.orders, version.tickets]);
            return { orders, tickets };
        } catch (error) {
            // Later headings share the same signal and must be able to retry a failed read.
            if (signal && versions.get(signal) === version) {
                versions.delete(signal);
            }
            throw error;
        }
    }

    async function getTicketMatches(base: CountFilteredRequest, ticketFilter: StamhoofdFilter, versionSignal: AbortSignal, signal?: AbortSignal) {
        const filter = getOrderQueryFilter(base);
        const { indexFilter } = splitIndexFilter(filter, OrderRequiredFilterHelper.getDefault(manager.preview.id), true);
        const key = JSON.stringify([indexFilter, ticketFilter]);
        let shared = ticketMatches.get(versionSignal);
        if (!shared || shared.key !== key) {
            const result = manager.orders.getTicketMatches(indexFilter, ticketFilter, versionSignal);
            shared = { key, indexFilter, ticketFilter, result };
            ticketMatches.set(versionSignal, shared);
        }
        try {
            const ids = await shared.result;
            shared.ids = ids;
            return ids;
        } catch (error) {
            if (ticketMatches.get(versionSignal) === shared) {
                ticketMatches.delete(versionSignal);
            }
            // Toggling another group replaces the page, but keeps pending headings.
            if (versionSignal.aborted && signal && !signal.aborted) {
                return manager.orders.getTicketMatches(indexFilter, ticketFilter, signal);
            }
            throw error;
        }
    }

    function ticketSelectionCheck(load: AbortSignal, version: Awaited<ReturnType<typeof readVersion>>): SelectionVersionCheck {
        return async (collected) => {
            if (destroyed || version.orders !== await manager.orders.getChangeToken()) {
                return false;
            }
            const current = await manager.tickets.getChangeToken(true);
            if (version.tickets === current) {
                return true;
            }
            // A scan can change the displayed tickets without changing any matching order IDs.
            const original = ticketMatches.get(load);
            if (!original?.ids) {
                return false;
            }
            const ids = original.ids;
            if (collected) {
                const expected = new Set(ids);
                for (const id of collected.excluded.keys()) {
                    expected.delete(id);
                }
                if (expected.size !== collected.ids.length || !collected.ids.every(id => expected.delete(id))) {
                    return false;
                }
            }
            const fresh = await manager.orders.getTicketMatches(original.indexFilter, original.ticketFilter, actionSignal);
            return fresh.size === ids.size && [...fresh].every(id => ids.has(id))
                && !destroyed && version.orders === await manager.orders.getChangeToken()
                && current === await manager.tickets.getChangeToken(true);
        };
    }

    async function cachedTicketsChanged(signals: ReadonlySet<AbortSignal | undefined>, lifetime: AbortSignal) {
        // Compare only loads that actually used a ticket filter. A scan in a
        // different tab changes the store without sending a local ticket event.
        const reads = [];
        for (const signal of signals) {
            const tickets = signal && !signal.aborted && versions.get(signal)?.tickets;
            if (signal && tickets) {
                reads.push({ signal, tickets });
            }
        }
        if (!reads.length || pendingSync?.ticketRefresh) {
            return false;
        }
        const current = await manager.settings.get<string>(WebshopSettingsKeys.TicketsChangeToken);
        lifetime.throwIfAborted();
        for (const { signal, tickets } of reads) {
            if (await tickets !== current && !signal.aborted) {
                return true;
            }
        }
        return false;
    }

    let externalRefresh: AbortSignal | undefined;
    let localReset = false;
    const syncReloads = new WeakSet<AbortSignal>();
    const localPageRetries = new WeakSet<LimitedFilteredRequest>();
    let accessDenied: SimpleError | SimpleErrors | undefined;
    const syncDelay = 5_000;

    function resetForTicketFilter(table: TableObjectFetcher<ObjectType>, downloaded = false) {
        if (!featureEnabled('table-list-view') || !filterNeedsTickets(table.filter)) {
            return false;
        }

        if (downloaded && pendingSync && (pendingSync.background || pendingSync.localPage?.signal === table.loadSignal)) {
            pendingSync.ticketRefresh = { table, signal: table.loadSignal };
            return true;
        }

        if (downloaded && !pendingSync) {
            const signal = table.loadSignal;
            if (externalRefresh === signal) {
                return true;
            }
            const download = manager.tickets.pendingDownload;
            if (download) {
                // Keep per-page events for detail views. Replace the list once, even after a partial sync.
                externalRefresh = signal;
                const lifetime = manager.syncSignal;
                download.then(() => {
                    if (externalRefresh !== signal) {
                        return;
                    }
                    externalRefresh = undefined;
                    if (!destroyed && !signal.aborted && !lifetime.aborted) {
                        // Reading this download must not immediately request its last page again.
                        objectFetcher.nextInternetAttempt = Date.now() + syncDelay;
                        resetForTicketFilter(table, true);
                    }
                }).catch(reportCaughtException('browser.dashboard.use_orders_object_fetcher'));
                return true;
            }
        }

        reloadTable(table, !downloaded, false);
        return true;
    }

    function reloadTable(table: TableObjectFetcher<ObjectType>, local: boolean, resetTotal = true): void {
        // A local scan is already committed. Read it immediately, even when the
        // scan itself starts a reconnect or an order update replaces the page.
        localReset = local;
        try {
            table.reset(resetTotal, true);
        } finally {
            localReset = false;
        }
        if (local) {
            if (!destroyed) {
                reactive(objectFetcher).syncInBackground(table.loadSignal);
            }
            if (pendingSync) {
                pendingSync.localPage = { table, signal: table.loadSignal, empty: false };
                // The new page includes all ticket pages committed before this reset.
                pendingSync.ticketRefresh = undefined;
            }
        }
        if (pendingSync) {
            syncReloads.add(table.loadSignal);
        }
    }

    let destroyed = false;
    const waitingForTotal = new WeakSet<AbortSignal>();
    let waitingForRows: AbortSignal | undefined;
    let pendingSync: {
        signals: Set<AbortSignal | undefined>;
        promise: Promise<boolean>;
        background: boolean;
        localPage?: { table: TableObjectFetcher<ObjectType>; signal: AbortSignal; empty: boolean };
        ticketRefresh?: { table: TableObjectFetcher<ObjectType>; signal: AbortSignal };
    } | undefined;
    let ticketRevision = 0;
    let receivedUpdates = false;
    let receivedOrders = false;
    let hasLoadedRows = false;
    const actionSignal = manager.syncSignal;
    const objectFetcher = {
        assertActionAccess: () => manager.assertCachedOrderAccess(actionSignal),
        isOffline: false,
        lastInternetLoad: 0,
        nextInternetAttempt: 0,
        // Only a pending table reload will read the changes without a refresh from the sync event.
        get isWaitingForInternet() {
            return !!waitingForRows && !waitingForRows.aborted;
        },
        isGroupRefreshPending(loadSignal: AbortSignal) {
            return externalRefresh === loadSignal || pendingSync?.ticketRefresh?.signal === loadSignal;
        },
        onAccessDenied(table: TableObjectFetcher<ObjectType>) {
            this.reset();
            accessDenied = manager.orderAccessError();
            table.reset(true, true, accessDenied);
        },
        async onNewTickets(table: TableObjectFetcher<ObjectType>, tickets: TicketPrivate[]) {
            if (isSyncAccessDenied(table.errorState)) {
                return;
            }
            ticketRevision++;
            receivedUpdates = true;
            const listEnabled = featureEnabled('table-list-view');
            // A full reload reads the synced tickets itself. Retained rows and
            // reused counts still need the update when a group is toggled offline.
            if (this.isWaitingForInternet && (!listEnabled || (!table.objects.length && table.totalFilteredCount === null))) {
                if (listEnabled && waitingForRows && filterNeedsTickets(table.filter)) {
                    syncReloads.add(waitingForRows);
                }
                return;
            }
            if (resetForTicketFilter(table, true) || !table.objects.length) {
                return;
            }

            const loaded = new Set(table.objects.map(order => order.id));
            const signal = manager.syncSignal;
            const changes = await manager.tickets.withPendingPatches(tickets.filter(ticket => loaded.has(ticket.orderId)));
            if (signal.aborted || destroyed) {
                return;
            }
            // Overlapping pages can contain separate instances of the same order.
            const ticketsByOrder = new Map<string, TicketPrivate[]>();
            for (const ticket of changes) {
                const updates = ticketsByOrder.get(ticket.orderId);
                if (updates) {
                    updates.push(ticket);
                } else {
                    ticketsByOrder.set(ticket.orderId, [ticket]);
                }
            }
            for (const order of table.objects) {
                const updates = ticketsByOrder.get(order.id);
                if (updates) {
                    order.addTickets(updates);
                }
            }
        },
        onNewTicketPatches(table: TableObjectFetcher<ObjectType>, patches: AutoEncoderPatchType<TicketPrivate>[]) {
            if (isSyncAccessDenied(table.errorState)) {
                return;
            }
            ticketRevision++;
            if (resetForTicketFilter(table)) {
                return;
            }
            // Apply each ticket's patches in order, including on overlapping pages.
            const patchesByTicket = new Map<string, typeof patches>();
            for (const patch of patches) {
                const id = patch.id;
                const updates = patchesByTicket.get(id);
                if (updates) {
                    updates.push(patch);
                } else {
                    patchesByTicket.set(id, [patch]);
                }
            }
            for (const order of table.objects) {
                for (const ticket of order.tickets) {
                    const updates = patchesByTicket.get(ticket.id);
                    if (!updates) {
                        continue;
                    }
                    for (const patch of updates) {
                        ticket.set(ticket.patch(patch));
                    }
                }
            }
        },
        onOrdersChanged(table: TableObjectFetcher<ObjectType>, updated: PrivateOrder[] = []) {
            if (isSyncAccessDenied(table.errorState)) {
                return;
            }
            receivedUpdates = true;
            receivedOrders = true;
            // Search and filter changes reload the rows but reuse the previous total.
            // Only a full reload will pick up all changes from this sync.
            if (this.isWaitingForInternet && !table.objects.length && table.totalCount === null && table.totalFilteredCount === null) {
                if (waitingForRows) {
                    syncReloads.add(waitingForRows);
                }
                return;
            }

            // Preserve references and tickets for open orders, including overlapping pages.
            if (updated.length && table.objects.length) {
                const loaded = new Map<string, ObjectType[]>();
                for (const item of table.objects) {
                    const id = item.id;
                    const instances = loaded.get(id);
                    if (instances) {
                        instances.push(item);
                    } else {
                        loaded.set(id, [item]);
                    }
                }
                for (const order of updated) {
                    for (const item of loaded.get(order.id) ?? []) {
                        item.deepSet(order);
                    }
                }
            }
            reloadTable(table, pendingSync?.localPage?.signal === table.loadSignal);
        },
        extendSort(list: SortList) {
            return extendSort(list, featureEnabled('table-list-view'));
        },
        get preserveExplicitSelection() {
            return featureEnabled('table-list-view') ? 'local' as const : undefined;
        },
        retainSelectionIds(previous: AbortSignal, next: AbortSignal) {
            const matches = ticketMatches.get(previous);
            if (matches?.ids) {
                ticketMatches.set(next, matches);
            }
        },
        getCachedSelectionIds(signal: AbortSignal) {
            return ticketMatches.get(signal)?.ids;
        },
        getBulkSort(list: SortList) {
            return list.length === 3 && featureEnabled('table-list-view') ? groupedSort(list) : undefined;
        },
        getSortValue(order: ObjectType, key: string) {
            return ordersIndexedDBSorters.get(key)?.getValue(order);
        },
        async denyAccess(error: SimpleError | SimpleErrors, background = false) {
            const firstDenial = !accessDenied;
            accessDenied = error;
            total = undefined;
            this.isOffline = false;
            this.lastInternetLoad = 0;
            if (firstDenial && !destroyed && (background || hasLoadedRows)) {
                await manager.orders.eventBus.sendEvent('invalidated', []);
            }
        },
        async assertCachedAccess(lifetime: AbortSignal) {
            try {
                await manager.assertCachedOrderAccess(lifetime);
            } catch (error) {
                if (isSyncAccessDenied(error)) {
                    await this.denyAccess(error);
                }
                throw error;
            }
        },
        async syncBeforeReading(signal?: AbortSignal, reloadRows = false, allowCachedRead = false) {
            signal?.throwIfAborted();
            // After a denial only a successful download can restore access, even if
            // the next search starts while the connection is unavailable again.
            if (accessDenied) {
                return this.loadFromInternet(signal);
            }
            // Group counts use their own signal. Keep them on the local page until
            // another search or a reset replaces the scan's load signal.
            const local = pendingSync?.localPage?.signal;
            if (signal && (localReset || (local && !local.aborted && (local === signal || !reloadRows)))) {
                return false;
            }
            // Clearing a filter discards the table total. If the last cache was empty,
            // wait for the download unless another tab has already stored orders.
            if (this.isOffline && allowCachedRead && total?.count === 0) {
                const lifetime = manager.syncSignal;
                allowCachedRead = await manager.orders.countAll() > 0;
                lifetime.throwIfAborted();
                signal?.throwIfAborted();
            }
            if (this.isOffline ? !allowCachedRead : this.lastInternetLoad === 0) {
                if (!reloadRows || !signal) {
                    return this.loadFromInternet(signal);
                }
                waitingForRows = signal;
                try {
                    return await this.loadFromInternet(signal);
                } finally {
                    if (waitingForRows === signal) {
                        waitingForRows = undefined;
                    }
                }
            }

            this.syncInBackground(signal);
        },
        syncInBackground(signal?: AbortSignal) {
            const lifetime = manager.syncSignal;
            this.loadFromInternet(signal, true).catch((error: unknown) => {
                if (!isSyncCancelled(lifetime, error)) {
                    reportCaughtException('browser.dashboard.use_orders_object_fetcher')(error);
                }
            });
        },
        loadFromInternet(signal?: AbortSignal, background = false) {
            if (pendingSync) {
                pendingSync.signals.add(signal);
                return pendingSync.promise;
            }

            const signals = new Set([signal]);
            const lifetime = manager.syncSignal;
            const promise = this.doLoadFromInternet(signals, background).finally(() => {
                if (pendingSync?.signals === signals) {
                    // Ticket pages commit independently. Publish them together, even after a partial download.
                    const { ticketRefresh, localPage } = pendingSync;
                    pendingSync = undefined;
                    if (destroyed || lifetime.aborted) {
                        return;
                    }
                    // A scan can empty the local page before the reconnect fails.
                    // Re-read it offline so the table schedules its usual retry.
                    const refresh = ticketRefresh ?? (this.isOffline && localPage?.empty ? localPage : undefined);
                    if (refresh && !refresh.signal.aborted && resetForTicketFilter(refresh.table, true)) {
                        syncReloads.add(refresh.table.loadSignal);
                    }
                }
            });
            pendingSync = { signals, promise, background };
            return promise;
        },
        /** Returns whether the waiting row request must restart after a partial download. */
        async doLoadFromInternet(signals: ReadonlySet<AbortSignal | undefined>, background: boolean): Promise<boolean> {
            if (!accessDenied && Date.now() < this.nextInternetAttempt) {
                return false;
            }
            receivedUpdates = false;
            receivedOrders = false;
            // Orders are committed per page, but 'fetched' is only sent after the final page.
            const lifetime = manager.syncSignal;
            const ordersBeforeSync = await manager.settings.get<string>(WebshopSettingsKeys.OrdersChangeToken);
            lifetime.throwIfAborted();
            // Counts and rows can join while the token is being read. A caller without
            // a signal still needs the sync even if the original caller cancelled.
            if (pendingSync?.signals !== signals) {
                return false;
            }
            if ([...signals].every(signal => signal?.aborted)) {
                // A new caller must start its own sync even before this promise settles.
                pendingSync = undefined;
                return false;
            }

            // Only a failed foreground load needs an immediate manual retry.
            let throttle = background;
            try {
                await manager.syncAll({
                    verifyOrderAccess: true,
                    onStoredDenial: () => this.denyAccess(manager.orderAccessError(), background),
                });
                lifetime.throwIfAborted();
                accessDenied = undefined;
                // A scan PATCH can fail independently of an otherwise successful download.
                manager.tickets.trySavePatches().catch((error: unknown) => {
                    if (!isSyncCancelled(lifetime, error)) {
                        reportCaughtException('browser.dashboard.use_orders_object_fetcher')(error);
                    }
                });
                this.isOffline = false;
                this.lastInternetLoad = Date.now();
                throttle = true;
                if (background && !receivedOrders && !destroyed) {
                    // This search may already have published a local page and counts.
                    const current = await manager.settings.get<string>(WebshopSettingsKeys.OrdersChangeToken);
                    lifetime.throwIfAborted();
                    const changed = current !== ordersBeforeSync || await cachedTicketsChanged(signals, lifetime);
                    lifetime.throwIfAborted();
                    if (changed && !receivedOrders && !destroyed) {
                        await manager.orders.eventBus.sendEvent('invalidated', []);
                    }
                }
                return false;
            } catch (e) {
                lifetime.throwIfAborted();
                if (isSyncAccessDenied(e)) {
                    await this.denyAccess(e, background);
                }
                if (accessDenied) {
                    throw accessDenied;
                }
                const failure = syncFailureKind(e);
                const networkError = failure === 'network';
                if (networkError) {
                    console.warn('Failed to fetch new orders from the network', e);
                    this.isOffline = true;
                }
                // A failed download can outlive the webshop. Reading settings would reopen IndexedDB.
                if (destroyed && [...signals].every(signal => signal?.aborted)) {
                    return false;
                }
                const ordersAfterSync = await manager.settings.get<string>(WebshopSettingsKeys.OrdersChangeToken);
                lifetime.throwIfAborted();
                const partialOrders = ordersBeforeSync !== ordersAfterSync
                    || (background && !receivedOrders && !destroyed && await cachedTicketsChanged(signals, lifetime));
                lifetime.throwIfAborted();
                const restartWaitingRead = partialOrders && !background && this.isWaitingForInternet;
                if (partialOrders && !restartWaitingRead) {
                    // A cancelled group count can leave no row request to notice the partial download.
                    await manager.orders.eventBus.sendEvent('invalidated', []);
                }
                // A failed reconnect is shared by the ticket refresh and any waiting next page.
                const transient = failure === 'temporary';
                // An empty filtered page can still have a non-empty local order cache.
                let hasCachedOrders = hasLoadedRows || (total?.count ?? 0) > 0;
                if (this.isOffline && transient && !hasCachedOrders) {
                    // A download in this or another tab can populate the cache after an empty count.
                    hasCachedOrders = await manager.orders.countAll() > 0;
                    lifetime.throwIfAborted();
                }
                const offlineRetry = this.isOffline && hasCachedOrders && transient;
                if (!networkError && !offlineRetry) {
                    throw e;
                }
                if (offlineRetry) {
                    reportCaughtException('browser.dashboard.use_orders_object_fetcher')(e);
                }
                throttle = offlineRetry || hasLoadedRows || this.lastInternetLoad !== 0 || receivedUpdates || partialOrders;
                // Offline retries already refresh both counts after this sync. Restarting
                // the table would reset the delay before the next retry.
                return restartWaitingRead && !(waitingForRows && waitingForTotal.has(waitingForRows));
            } finally {
                // A partial sync can recreate the same heading that started it.
                if (throttle) {
                    this.nextInternetAttempt = Date.now() + syncDelay;
                }
            }
        },

        async fetch(data: LimitedFilteredRequest, options?: Parameters<ObjectFetcher<ObjectType>['fetch']>[1]) {
            data = toRaw(data);
            // Bulk actions can span several pages without a table load signal.
            const lifetime = actionSignal;
            lifetime.throwIfAborted();
            const signal = options?.signal ?? lifetime;
            console.log('Orders(IndexedDb).fetch', data);
            const results: PrivateOrderWithTickets[] = [];
            const filters = [data.filter];

            const searchFilter = searchToFilter(data.search);
            if (searchFilter !== null) {
                filters.push(searchFilter);
            }

            if (data.pageFilter && accessDenied) {
                throw accessDenied;
            }
            if (!data.pageFilter && (accessDenied || !localPageRetries.delete(data))) {
                const partialOrders = await this.syncBeforeReading(options?.signal, !options?.bulk, options?.allowCachedRead);
                if (partialOrders && !options?.bulk && options?.signal) {
                    // A search or sort can retain counts from before this interrupted download.
                    // Let the table restart with fresh counts before reading the first page.
                    return { results, next: undefined, isCurrent: async () => false };
                }
            } else if (pendingSync && !pendingSync.background && !options?.allowCachedRead && !(options?.signal && pendingSync.localPage?.signal === options.signal)) {
                // A continuation can join a reconnect but does not refresh the earlier rows.
                pendingSync.signals.add(options?.signal);
                await pendingSync.promise;
            }
            options?.signal?.throwIfAborted();
            // The sync throttle and continuation cursors only skip network requests.
            await this.assertCachedAccess(lifetime);
            options?.signal?.throwIfAborted();

            // validate sort
            if (data.sort.length === 0) {
                throw new Error('No sort items set');
            }

            const listEnabled = featureEnabled('table-list-view');
            const grouped = data.sort.length === 3 && listEnabled ? groupedSort(data.sort) : null;
            if (!grouped && data.sort.length > 2) {
                throw new Error('Too many sort items set');
            }

            if (!data.sort.some(item => item.key === 'id')) {
                throw new Error('No valid sort set, or id is not in the sort list');
            }

            const sortItem = data.sort[0] as (SortItem & { key: OrderIndexedDBIndex | 'id' });

            if (sortItem.key === 'id' && data.sort.length > 1) {
                // We don't support this
                throw new Error('Sorting first by id and other keys is not supported');
            }

            // create filter
            const filter = mergeFilters(filters, '$and');

            console.log('Orders(IndexedDb).fetch', 'streamOrders, filter', filter, 'sortItem', sortItem, 'limit', data.limit);

            const resume = resumeStates.get(data);
            const indexKeyToResumeAfter = resume?.indexKeyToResumeAfter ?? null;

            const { indexFilter, coversFilter, ticketFilter } = splitIndexFilter(filter, OrderRequiredFilterHelper.getDefault(manager.preview.id), listEnabled);
            let trackLocalTickets = false;
            let canAppend: (() => boolean) | undefined;
            const pageOptions = {
                callback: (order: PrivateOrderWithTickets, db: IDBDatabase) => {
                    // The read transaction already includes scans that completed during sorting.
                    if (trackLocalTickets && !canAppend) {
                        const changedOrders = manager.tickets.captureLocalVersion(db);
                        canAppend = () => changedOrders(results).length === 0;
                    }
                    results.push(order);
                },
                limit: data.limit,
                signal,
            };

            let groupedCursor: IDBValidKey[] | null = null;
            // A selection made in a group can still be active on the first page in columns.
            const versionedColumns = listEnabled && !grouped && !data.pageFilter;
            let isCurrent: (() => Promise<boolean>) | undefined;
            let isSelectionCurrent: SelectionVersionCheck | undefined;
            if (!options?.bulk && versionedColumns) {
                const needsTickets = filterNeedsTickets(filter);
                const version = await readVersion(options?.signal, needsTickets);
                signal.throwIfAborted();
                if (needsTickets && options?.signal) {
                    isSelectionCurrent = ticketSelectionCheck(options.signal, version);
                }
                isCurrent = async () => version.orders === await manager.orders.getChangeToken()
                    && !destroyed
                    && (!needsTickets || version.tickets === await manager.settings.get<string>(WebshopSettingsKeys.TicketsChangeToken));
            }
            // Ticket events only update published rows. A scan during the page read
            // also matters when tickets do not determine the filter or the cursor.
            const revision = ticketRevision;
            const isPageCurrent = options?.bulk || (listEnabled && filterNeedsTickets(filter))
                ? undefined
                : () => {
                        if (revision === ticketRevision) {
                            return true;
                        }
                        // A slow local page can outlive the sync throttle. Retrying this
                        // same request must not redownload the ticket that invalidated it.
                        if (!data.pageFilter) {
                            localPageRetries.add(data);
                        }
                        return false;
                    };
            let bulk = resume?.bulk;
            if (listEnabled && !bulk && (indexFilter || !data.pageFilter)) {
                await refreshBeforeFiltering(indexFilter, signal);
            }
            if (grouped && options?.bulk) {
                // A sync can move orders across the cursor in either direction. Freeze membership and order once per action.
                if (!bulk) {
                    const candidates = indexFilter && !ticketFilter ? await manager.orders.getCandidateIds(indexFilter, { signal, allowGroupFilters: listEnabled }) : null;
                    let ids = candidates?.ids ?? null;
                    if (ticketFilter) {
                        ids = await manager.orders.getTicketMatches(indexFilter, ticketFilter, signal);
                    } else if (!coversFilter || candidates?.exact === false) {
                        const matches = new Set<string>();
                        await manager.streamOrdersWithPatchedTickets({
                            callback: (order) => {
                                matches.add(order.id);
                            },
                            filter,
                            ids: ids ? [...ids] : undefined,
                            withTickets: false,
                            signal,
                        });
                        ids = matches;
                    }
                    const page = await manager.orders.sortGroupedIds(ids, grouped, null, signal);
                    bulk = { ids: page.ids, idOffset: 0 };
                }
                signal.throwIfAborted();
                const visited = await manager.streamOrdersWithPatchedTickets({ ...pageOptions, ...bulk });
                bulk = { ids: bulk.ids, idOffset: bulk.idOffset + visited };
            } else if (indexFilter || grouped || (options?.selectionProbe && ticketFilter)) {
                if (grouped) {
                    const needsTickets = filterNeedsTickets(filter);
                    const version = await readVersion(options?.signal, needsTickets);
                    options?.signal?.throwIfAborted();
                    const tickets = needsTickets ? version.tickets : await manager.tickets.getChangeToken(false);
                    trackLocalTickets = !needsTickets;
                    options?.signal?.throwIfAborted();
                    const ordersCurrent = async () => version.orders === await manager.orders.getChangeToken() && !destroyed;
                    isCurrent = async () => await ordersCurrent() && tickets === await manager.tickets.getChangeToken(needsTickets);
                    if (!needsTickets) {
                        isSelectionCurrent = ordersCurrent;
                    } else if (options?.signal) {
                        isSelectionCurrent = ticketSelectionCheck(options.signal, version);
                    }
                }
                // Find and sort the matching orders on their stored index values, so only the orders of this page get decoded
                let ids: Set<string> | null = null;
                if (options?.selectionProbe && ticketFilter) {
                    ids = await manager.orders.getTicketMatches(indexFilter, ticketFilter, signal);
                } else if (indexFilter) {
                    ids = (await manager.orders.getCandidateIds(indexFilter, { signal, allowGroupFilters: listEnabled })).ids;
                }
                const page = grouped
                    ? await manager.orders.sortGroupedIds(ids, grouped, indexKeyToResumeAfter as IDBValidKey[] | null, signal)
                    : null;
                const sortedIds = page?.ids ?? await manager.orders.sortIds(ids!, sortItem, indexKeyToResumeAfter, signal);
                signal.throwIfAborted();

                await manager.streamOrdersWithPatchedTickets({
                    ...pageOptions,
                    filter,
                    ids: sortedIds,
                    idOffset: page?.idOffset,
                });
                if (page && results.length >= data.limit && results.length > 0) {
                    // Resume with the exact stored keys, even when the decoded order has different defaults.
                    groupedCursor = page.cursorFor(results[results.length - 1].id);
                }
            } else {
                await manager.streamOrdersWithPatchedTickets({
                    ...pageOptions,
                    filter,
                    sortItem,
                    after: indexKeyToResumeAfter,
                });
            }

            await this.assertCachedAccess(lifetime);
            // create next request
            const lastItem = results[results.length - 1];
            let next: LimitedFilteredRequest | undefined = undefined;

            if (lastItem && results.length >= data.limit && (!bulk || bulk.idOffset < bulk.ids.length)) {
                const pageFilter = getSortFilter(lastItem, ordersIndexedDBSorters, data.sort);

                next = new LimitedFilteredRequest({
                    filter: data.filter,
                    sort: data.sort,
                    limit: data.limit,
                    search: data.search,
                    pageFilter,
                });

                if (!pageFilter || JSON.stringify(pageFilter) === JSON.stringify(data.pageFilter)) {
                    console.error('Found infinite loading loop for', data);
                    next = undefined;
                }
            }

            console.log('[Done] Orders(IndexedDb).fetch', { results, next });

            const localPage = pendingSync?.localPage;
            if (!data.pageFilter && results.length === 0 && localPage && localPage.signal === options?.signal) {
                localPage.empty = true;
            } else if (!data.pageFilter && results.length === 0 && this.isOffline) {
                // Another tab can remove the last match after counting, or before a sort
                // that reuses the previous counts. Let the table recount before retrying.
                const validate = options?.isFirstPageCurrent ?? isCurrent;
                if (validate && !await validate()) {
                    return { results, next: undefined, isCurrent: validate };
                }
                // Retry offline unless collapsing groups hid the last cached match.
                const hiddenMatch = grouped && options?.uncollapsedQuery && !options.bulk
                    && await this.countCachedOrders(options.uncollapsedQuery, { signal: options.signal, uncollapsedQuery: options.uncollapsedQuery }, 1) > 0;
                if (!hiddenMatch) {
                    throw new SimpleError({
                        code: 'network_error',
                        message: 'No internet connection',
                    });
                }
            }

            if (next) {
                resumeStates.set(next, {
                    indexKeyToResumeAfter: bulk ? null : groupedCursor ?? getSortIndexKey(lastItem, sortItem),
                    bulk,
                });
            }

            if (!options?.bulk && results.length && !options?.signal?.aborted) {
                hasLoadedRows = true;
                // Recreated headings must not restart the sync that triggered a slow local read.
                if (!data.pageFilter && options?.signal && syncReloads.delete(options.signal)) {
                    this.nextInternetAttempt = Date.now() + syncDelay;
                }
            }
            return { results, next, isCurrent, isSelectionCurrent, isPageCurrent: trackLocalTickets ? canAppend : isPageCurrent };
        },
        async fetchCount(data: CountFilteredRequest, options?: CountOptions): Promise<number> {
            data = toRaw(data);
            console.log('Orders(IndexedDb).fetchCount', data);

            const lifetime = actionSignal;
            lifetime.throwIfAborted();
            const signal = options?.signal;
            const countTotal = !options?.onMatch && !data.search && data.filter !== null && OrderRequiredFilterHelper.isDefault(manager.preview.id, data.filter);
            if (countTotal && signal) {
                waitingForTotal.add(signal);
            }
            try {
                await this.syncBeforeReading(signal, false, options?.allowCachedRead);
            } finally {
                if (countTotal && signal) {
                    waitingForTotal.delete(signal);
                }
            }
            signal?.throwIfAborted();
            await this.assertCachedAccess(lifetime);
            signal?.throwIfAborted();

            const count = await this.countCachedOrders(data, options);
            await this.assertCachedAccess(lifetime);
            signal?.throwIfAborted();
            return count;
        },
        async countCachedOrders(data: CountFilteredRequest, { signal: loadSignal, onMatch, versionSignal = loadSignal, uncollapsedQuery, groupFilter }: CountOptions = {}, limit?: number) {
            // Only a table load can share a version. Standalone counts still stop on close.
            const signal = loadSignal ?? actionSignal;
            const listEnabled = featureEnabled('table-list-view');
            const countTotal = (!onMatch || listEnabled) && !data.search && data.filter && OrderRequiredFilterHelper.isDefault(manager.preview.id, data.filter);
            if (listEnabled && countTotal) {
                await refreshBeforeFiltering(null, signal);
                signal.throwIfAborted();
            }
            const version = versionSignal && listEnabled
                ? await readVersion(versionSignal, filterNeedsTickets(data.filter))
                : undefined;
            signal.throwIfAborted();
            if (countTotal) {
                if (onMatch) {
                    const ids = await manager.orders.getIndexedOrderIds(signal);
                    signal.throwIfAborted();
                    let count = 0;
                    for (const id of ids) {
                        onMatch(id);
                        count++;
                    }
                    return count;
                }
                if (version && total?.orders === version.orders) {
                    return total.count;
                }
                const count = await manager.orders.countAll();
                if (!signal.aborted) {
                    total = { orders: version?.orders, count };
                }
                return count;
            }

            const filter = getOrderQueryFilter(data);
            const required = OrderRequiredFilterHelper.getDefault(manager.preview.id);
            const { indexFilter, coversFilter, ticketFilter } = splitIndexFilter(filter, required, listEnabled);
            if (listEnabled) {
                await refreshBeforeFiltering(indexFilter, signal);
            }
            const sorted = listEnabled && indexFilter ? await manager.orders.getSortedGroup(indexFilter) : undefined;
            signal.throwIfAborted();
            if (sorted && coversFilter) {
                if (onMatch) {
                    for (const id of sorted.ids()) {
                        onMatch(id);
                    }
                }
                return sorted.count;
            }
            // The sorted page omits collapsed headings. Count them against the common query.
            if (listEnabled && !sorted && groupFilter && uncollapsedQuery && versionSignal && !onMatch && (coversFilter || ticketFilter)) {
                const group = getGroupIndexLookup(groupFilter);
                const base = splitIndexFilter(getOrderQueryFilter(uncollapsedQuery), required, true).indexFilter;
                // Exact searches already seek directly to each candidate in the group index.
                if (group && !group.exclude && !getFilterConjuncts(base).some(part => getExactIndexLookup(part))) {
                    let ids: Set<string> | null = null;
                    if (ticketFilter) {
                        ids = await getTicketMatches(uncollapsedQuery, ticketFilter, versionSignal, signal);
                    } else if (base) {
                        ids = (await manager.orders.getCandidateIds(base, { signal, count: true, allowGroupFilters: true })).ids;
                    }
                    return manager.orders.countGroup(group, ids, signal);
                }
            }
            const candidates = !sorted && indexFilter
                ? await manager.orders.getCandidateIds(indexFilter, {
                        signal,
                        count: true,
                        allowGroupFilters: listEnabled,
                    })
                : null;

            if (candidates && candidates.exact && coversFilter) {
                if (onMatch) {
                    for (const id of candidates.ids) {
                        onMatch(id);
                    }
                }
                return candidates.ids.size;
            }

            let count = 0;
            if (ticketFilter && (!candidates || candidates.exact)) {
                // Headings share the page's matches. A standalone progress count needs a fresh read.
                const ids = sorted?.ids() ?? candidates?.ids;
                const matches = uncollapsedQuery && versionSignal
                    ? await getTicketMatches(uncollapsedQuery, ticketFilter, versionSignal, signal)
                    : await manager.orders.getTicketMatches(indexFilter, ticketFilter, signal, ids);
                signal.throwIfAborted();
                if (!uncollapsedQuery && loadSignal && versionSignal === loadSignal && !onMatch && !limit) {
                    ticketMatches.set(loadSignal, {
                        key: JSON.stringify([indexFilter, ticketFilter]), indexFilter, ticketFilter, result: Promise.resolve(matches), ids: matches,
                    });
                }
                for (const id of ids ?? matches) {
                    if (matches.has(id)) {
                        onMatch?.(id);
                        count++;
                        if (limit && count >= limit) {
                            break;
                        }
                    }
                }
                return count;
            }
            await manager.streamOrdersWithPatchedTickets({
                callback: (order) => {
                    onMatch?.(order.id);
                    count++;
                },
                filter,
                ids: sorted ? sorted.ids() : candidates ? [...candidates.ids] : undefined,
                // Counting never looks at an order, let alone at its tickets
                withTickets: false,
                signal,
                limit,
            });
            console.log('[Done] Orders(IndexedDb).fetchCount', data, count);

            return count;
        },
        destroy() {
            destroyed = true;
        },
        prepareOnlineRetry() {
            this.nextInternetAttempt = 0;
        },
        reset() {
            hasLoadedRows = false;
            total = undefined;
            this.isOffline = false;
            this.lastInternetLoad = 0;
            this.nextInternetAttempt = 0;
            pendingSync = undefined;
        },
        ...overrides,
    };

    return objectFetcher;
}
