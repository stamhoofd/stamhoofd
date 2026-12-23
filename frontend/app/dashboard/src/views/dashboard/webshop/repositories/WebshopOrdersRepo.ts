import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, EncodeMedium, ObjectData } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { EventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import type { ObjectFetcher } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import { fetchAll } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import type { CountFilteredRequest, InMemoryFilterRunner, SortItem, SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { compileToInMemoryFilter, CountResponse, LimitedFilteredRequest, OrderStatus, PaginatedResponseDecoder, PrivateOrder, PrivateOrderWithTickets, privateOrderWithTicketsFilterCompilers, PrivatePayment, RecordChooseOneAnswer, RecordMultipleChoiceAnswer, SortItemDirection, Version } from '@stamhoofd/structures';
import { toRaw } from 'vue';
import { IndexBoxDecoder } from '../IndexBox';
import type { OrderIndexKey, OrderIndexLookup, OrderSortItem } from '../ordersIndexedDBSorters';
import { compareIndexKeys, compileOrderIdFilter, createPrivateOrderIndexBox, getExactIndexLookup, getFilterConjuncts, getGroupIndexLookup, getIndexKeysOfFilter, getMethodRanks, getOrderIdFilter, getPrivateOrderIndexes, groupedOrderKey, isIndexableValue, nullableDateIndexes, nullableGroupIndexes, OrderIndexedDBIndex, orderIndexesInMemoryFilterCompilers } from '../ordersIndexedDBSorters';
import type { UnsavedPaymentUpdate, WebshopDatabase, WebshopStoreName } from './WebshopDatabase';
import { WebshopSettingsKeys, WebshopSettingsStore } from './WebshopSettingsStore';
import type { ProgressListener, SyncProgress, withSyncRequest } from './syncProgress';
import { countSyncItems, finishPageDownload, getNewItemsFilter, isSyncAccessDenied, isSyncCancelled, SharedSync, SINGLE_FETCH_TIMEOUT_MS, throwSyncFailures } from './syncProgress';
import { SyncState } from './SyncState';
import { v4 as uuidv4 } from 'uuid';
import type { WebshopTicketsRepo } from './WebshopTicketsRepo';

const orderFilterCompilers = new Map(privateOrderWithTicketsFilterCompilers);
orderFilterCompilers.set('id', compileOrderIdFilter);

export function compileOrderFilter(filter: StamhoofdFilter) {
    return compileToInMemoryFilter(filter, orderFilterCompilers);
}

// Keep only the nested values used by privateOrderFilterCompilers. An IndexedDB
// key cursor cannot project fields from arrays or preserve their $elemMatch grouping.
function orderFilterDetails(order: PrivateOrder) {
    const data = order.data;
    const idOnly = (value: { id: string } | null) => value ? { id: value.id } : null;
    return {
        id: order.id,
        data: {
            checkoutMethod: idOnly(data.checkoutMethod),
            discountCodes: data.discountCodes.map(({ code }) => ({ code })),
            cart: {
                items: data.cart.items.map(item => ({
                    amount: item.amount,
                    product: idOnly(item.product),
                    productPrice: idOnly(item.productPrice),
                    options: item.options.map(({ option, optionMenu }) => ({ option: idOnly(option), optionMenu: idOnly(optionMenu) })),
                    fieldAnswers: item.fieldAnswers.map(({ field, answer }) => ({ field: idOnly(field), answer })),
                })),
            },
            recordAnswers: new Map([...data.recordAnswers].map(([key, answer]) => [key, {
                selected: 'selected' in answer ? answer.selected : undefined,
                selectedChoice: answer instanceof RecordChooseOneAnswer ? idOnly(answer.selectedChoice) : undefined,
                selectedChoices: answer instanceof RecordChooseOneAnswer || answer instanceof RecordMultipleChoiceAnswer ? answer.selectedChoices.map(idOnly) : undefined,
                value: 'value' in answer ? answer.value : undefined,
                dateValue: 'dateValue' in answer ? answer.dateValue : undefined,
            }])),
        },
        payments: order.payments.map(({ paidAt, method, price, transferDescription }) => ({ paidAt, method, price, transferDescription })),
    };
}

function detailRange() {
    return IDBKeyRange.bound([WebshopSettingsKeys.OrderFilterDetails], [WebshopSettingsKeys.OrderFilterDetails, []]);
}

class CompilerFilterError extends Error {}
class CallbackError extends Error {}

function orderLoadingError(error: unknown) {
    if (error instanceof SimpleError && error.code === 'loading_failed') {
        return error;
    }
    console.error(error);
    return new SimpleError({
        code: 'loading_failed',
        message: 'Failed to load local webshop orders',
        human: $t('%17k'),
    });
}

export class StalePaymentError extends SimpleError {
    // Stream progress before this row. Filtered-out orders advance the cursor but not the limit.
    visited = 0;
    delivered = 0;
    lastId?: string;

    constructor(readonly orderId?: string, readonly invalidation?: string) {
        super({
            code: 'loading_failed',
            message: 'Local order payment data is stale',
            human: $t('De betaalgegevens van deze bestelling zijn niet bijgewerkt op dit toestel. Vernieuw de bestellingen en probeer opnieuw.'),
        });
    }
}

/**
 * Responsible for webshop orders operations
 */
export class WebshopOrdersRepo {
    readonly eventBus = new EventBus<string, PrivateOrder[]>();

    private readonly store: OrdersStore;
    private readonly database: WebshopDatabase;
    private readonly sync = new SharedSync();
    readonly apiClient: WebshopOrdersApiClient;
    private readonly tickets: WebshopTicketsRepo;

    get isFetching() {
        return this.apiClient.isFetching;
    }

    /**
     * When the last completed sync ended
     */
    get lastUpdated() {
        return this.apiClient.state.lastUpdated;
    }

    /**
     * Whether at least one order has been fetched.
     */
    get hasFetchedOne() {
        return this.apiClient.hasFetchedOne;
    }

    /**
     * Whether a sync completed on this device since the offline orders were last cleared.
     */
    get hasCompletedSync() {
        return this.apiClient.state.hasCompletedSync;
    }

    private readonly getSyncSignal: () => AbortSignal;
    private readonly trackOrderAccess: <T>(request: Promise<T>, signal: AbortSignal, connection: IDBDatabase | null) => Promise<T>;

    constructor({ database, context, settingsStore, webshopId, tickets, getSyncSignal, trackOrderAccess }: {
        database: WebshopDatabase;
        context: SessionContext;
        settingsStore: WebshopSettingsStore;
        webshopId: string;
        tickets: WebshopTicketsRepo;
        getSyncSignal: () => AbortSignal;
        trackOrderAccess: <T>(request: Promise<T>, signal: AbortSignal, connection: IDBDatabase | null) => Promise<T>;
    }, read: typeof withSyncRequest) {
        this.trackOrderAccess = trackOrderAccess;
        this.getSyncSignal = getSyncSignal;
        this.database = database;
        this.apiClient = new WebshopOrdersApiClient({ context, settingsStore, webshopId }, read);
        this.store = new OrdersStore({ database });
        this.tickets = tickets;
    }

    reset() {
        this.apiClient.reset();
        this.store.reset();
    }

    close() {
        this.store.close();
    }

    /**
     * Get the orders from the backend and store them in the indexed db
     * @param isFetchAll true if all orders should be fetched (and not only the updated orders)
     * @param onProgress called while a sync of more than one page of new orders is running
     * @returns true if the backend returned updated orders
     */
    async fetchAllUpdated({ isFetchAll, onProgress, signal = this.getSyncSignal() }: { isFetchAll?: boolean; onProgress?: ProgressListener; signal?: AbortSignal } = {}): Promise<void> {
        if (isFetchAll) {
            // A full fetch clears the stored orders, so it can't join a running incremental sync
            await this.sync.waitUntilIdle();
        }
        return this.sync.run(async report => this.fetchAllUpdatedNow({ isFetchAll, onProgress: report, signal }), onProgress);
    }

    private async fetchAllUpdatedNow({ isFetchAll, onProgress, signal }: { isFetchAll?: boolean; onProgress: (progress: SyncProgress) => void; signal?: AbortSignal }): Promise<void> {
        signal?.throwIfAborted();
        const payments = await this.store.paymentSnapshot({ signal });
        let hadSuccessfulFetch = false;

        const accepted = new Map<string, PrivateOrder>();
        let lastPageDate: Date | undefined;

        let stored = Promise.resolve();

        const onResultsReceived = async (orders: PrivateOrder[]) => {
            signal?.throwIfAborted();
            if (isFetchAll && !hadSuccessfulFetch) {
                hadSuccessfulFetch = true;
                await this.store.clear(payments, this.apiClient.state);
                signal?.throwIfAborted();
            }

            if (orders.length) {
                // Reconciliation can replace an order with a newer version. Only the page advances the cursor.
                const pageDate = new Date(orders[orders.length - 1].updatedAt);
                // Offline lookups (e.g. while scanning) wait for every queued write, so never queue more than one page
                await stored;
                // Moving the cursor once this page and all pages before it are stored lets an interrupted sync resume here
                signal?.throwIfAborted();
                stored = this.storeSyncPage(orders, payments, accepted, signal).then(async () => {
                    lastPageDate = pageDate;
                    signal?.throwIfAborted();
                    await this.apiClient.state.setCursor(lastPageDate, { isComplete: false });
                });
                // Observe a rejection even while the next page is in flight. Awaiting stored still propagates it.
                void stored.catch(() => undefined);
            }
        };

        signal?.throwIfAborted();
        const download = this.apiClient.getAllUpdated({ isFetchAll, onResultsReceived, onProgress, signal });
        await finishPageDownload(download, () => stored);

        if (lastPageDate) {
            signal?.throwIfAborted();
            await this.apiClient.state.setCursor(lastPageDate, { isComplete: true });
            signal?.throwIfAborted();
            await this.store.refreshSyncEvents(accepted, payments);
        }

        const deletedOrders: PrivateOrder[] = [];
        const fetchedOrders: PrivateOrder[] = [];

        const { pendingTokens, markerIds } = this.store.paymentMarkerIndex();
        for (const order of accepted.values()) {
            if (order.status === OrderStatus.Deleted) {
                deletedOrders.push(order);
                continue;
            }

            // A failed payment write invalidates an earlier page without advancing
            // the database revision. Leave that order out until it is refreshed.
            signal?.throwIfAborted();
            const marker = markerIds?.has(order.id) !== false && await this.store.paymentInvalidation(order.id, pendingTokens, undefined, signal);
            if (marker || this.store.needsPaymentRefresh(order.id)) {
                continue;
            }
            fetchedOrders.push(order);
        }

        signal?.throwIfAborted();
        if (fetchedOrders.length > 0) {
            await this.eventBus.sendEvent('fetched', fetchedOrders);
        }

        signal?.throwIfAborted();
        if (deletedOrders.length > 0) {
            await this.eventBus.sendEvent('deleted', deletedOrders);
        }

        signal?.throwIfAborted();
        await this.apiClient.state.setCompleted(signal);
    }

    private async storeSyncPage(orders: PrivateOrder[], snapshot: PaymentSnapshot, accepted: Map<string, PrivateOrder>, signal?: AbortSignal) {
        const verify = new Map<string, string | null>();
        const { pendingTokens, markerIds } = this.store.paymentMarkerIndex();
        for (const { id } of orders) {
            signal?.throwIfAborted();
            // After a reload the marker survives without the in-memory payment. This page
            // may predate the failure, so only a new request can clear that marker.
            if (markerIds?.has(id) !== false && !snapshot.invalidations.has(id) && !this.store.needsPaymentRefresh(id)) {
                const marker = await this.store.paymentInvalidation(id, pendingTokens, undefined, signal);
                if (marker) {
                    verify.set(id, marker);
                }
            }
        }
        snapshot.verify = verify;
        signal?.throwIfAborted();
        await this.store.putAll(orders, { snapshot, syncState: this.apiClient.state });
        for (const order of orders) {
            accepted.set(order.id, order);
        }
        await this.verifyOrders(verify, accepted, snapshot.revision, signal);
    }

    private async verifyOrders(verify: Map<string, string | null>, verified: Map<string, PrivateOrder>, baseRevision: number, signal?: AbortSignal) {
        try {
            await this.verifyBatches(verify, verified, baseRevision, signal);
        } catch (error) {
            signal?.throwIfAborted();
            // Neither the sync nor the order PATCH will publish its batch after an error.
            await this.eventBus.sendEvent('invalidated', []);
            throw error;
        }
    }

    private async verifyBatches(verify: Map<string, string | null>, verified: Map<string, PrivateOrder>, baseRevision: number | undefined, signal?: AbortSignal) {
        const failures: unknown[] = [];
        // Bound the size of the GET query, including when a whole PATCH transaction rolled back.
        const batchSize = 25;
        const ids = [...verify.keys()];
        for (let offset = 0; offset < ids.length; offset += batchSize) {
            const pending = new Set(ids.slice(offset, offset + batchSize));
            try {
                await this.verifyBatch(pending, verify, verified, signal, baseRevision === undefined);
            } catch (error) {
                // Warn other tabs about unverified orders without reopening IndexedDB after close.
                if (signal?.aborted && baseRevision !== undefined) {
                    const pendingTokens = this.store.pendingPaymentTokens();
                    for (const id of pending) {
                        // An existing marker may already have been acknowledged by another tab.
                        if (!verify.get(id) && !this.store.needsPaymentRefresh(id) && !await this.store.paymentInvalidation(id, pendingTokens, 'storage-only')) {
                            await this.store.invalidatePayments([id], { baseRevision, payments: new Map() });
                        }
                    }
                }
                failures.push(error);
            }
        }
        throwSyncFailures(failures);
    }

    private async verifyBatch(pending: Set<string>, markers: ReadonlyMap<string, string | null>, verified: Map<string, PrivateOrder>, signal?: AbortSignal, recovering = false) {
        // Only retry the rows that changed during verification.
        for (let attempt = 0; attempt < 2; attempt++) {
            const ids = [...pending];
            signal?.throwIfAborted();
            const snapshot = await this.store.paymentSnapshot({ verificationIds: ids, signal });
            // A newer failure must not be acknowledged by this request.
            for (const id of ids) {
                const marker = markers.get(id);
                if (marker) {
                    snapshot.invalidations.set(id, marker);
                }
            }
            snapshot.verify = new Map();
            try {
                signal?.throwIfAborted();
                const orders = ids.length === 1
                    ? [signal ? await this.apiClient.getById(ids[0], signal) : await this.apiClient.getById(ids[0])]
                    : signal ? await this.apiClient.getByIds(ids, signal) : await this.apiClient.getByIds(ids);
                signal?.throwIfAborted();
                const returned = new Set(orders.map(order => order?.id));
                if (orders.length !== ids.length || !ids.every(id => returned.has(id))) {
                    throw new StalePaymentError();
                }
                const fresh = orders.filter((order): order is PrivateOrder => !!order);
                await this.store.putAll(fresh, { snapshot });
                for (const order of fresh) {
                    if (!snapshot.verify.has(order.id)) {
                        verified.set(order.id, order);
                        pending.delete(order.id);
                    }
                }
                if (!pending.size) {
                    return;
                }
                if (attempt === 1) {
                    throw new StalePaymentError();
                }
            } catch (error) {
                signal?.throwIfAborted();
                if (recovering) {
                    throw error;
                }
                const pendingTokens = this.store.pendingPaymentTokens();
                for (const id of pending) {
                    if (!this.store.needsPaymentRefresh(id) && !await this.store.paymentInvalidation(id, pendingTokens, undefined, signal)) {
                        await this.store.invalidatePayments([id], { baseRevision: snapshot.revision, payments: new Map() });
                    }
                }
                throw error;
            }
        }
    }

    /**
     * Fetch a single order from the server and store it in the offline database, without moving the sync cursor.
     * @returns undefined if the order does not exist or is deleted
     */
    async fetchById(id: string, invalidation?: string | null, signal?: AbortSignal): Promise<PrivateOrder | undefined> {
        const order = await this.fetchAndNotify(id, invalidation, signal);
        return order?.status === OrderStatus.Deleted ? undefined : order;
    }

    /** Recovery needs to distinguish an accepted deletion from a missing response. */
    async fetchAndNotify(id: string, invalidation?: string | null, signal?: AbortSignal) {
        const order = await this.fetchAndStoreOrder(id, invalidation, signal);
        signal?.throwIfAborted();
        if (order) {
            await this.store.assertPaymentCurrent(id, undefined, undefined, signal);
            signal?.throwIfAborted();
            await this.eventBus.sendEvent(order.status === OrderStatus.Deleted ? 'deleted' : 'fetched', [order]);
        }
        return order;
    }

    private async fetchAndStoreOrder(id: string, invalidation?: string | null, signal?: AbortSignal) {
        if (invalidation === undefined) {
            invalidation = await this.store.paymentInvalidation(id, undefined, undefined, signal);
        }

        signal?.throwIfAborted();
        const snapshot = await this.store.paymentSnapshot({ verificationIds: [id], signal });
        if (invalidation) {
            snapshot.invalidations.set(id, invalidation);
        }
        snapshot.verify = new Map();
        signal?.throwIfAborted();
        const order = signal ? await this.apiClient.getById(id, signal) : await this.apiClient.getById(id);
        signal?.throwIfAborted();
        if (!order) {
            return undefined;
        }
        await this.store.putAll([order], { snapshot });
        if (!snapshot.verify.has(id)) {
            return order;
        }
        const verified = new Map<string, PrivateOrder>();
        await this.verifyBatch(new Set([id]), snapshot.verify, verified, signal);
        return verified.get(id);
    }

    /**
     * Delete the orders from the offline database.
     * Logic to delete the orders from the server is currenlty handled elsewhere (should probably be refactored).
     */
    async deleteFromDatabase(orders: PrivateOrder[]): Promise<void> {
        for (const order of orders) {
            await this.store.delete(order.id);
        }
        await this.eventBus.sendEvent('deleted', orders);
    }

    /**
     * Patch all orders on the server and store the patched orders in the offline database.
     */
    async putPatches(patches: PatchableArrayAutoEncoder<PrivateOrder>, onRefreshFailure?: (confirmed: readonly PrivateOrder[]) => void) {
        const signal = this.getSyncSignal();
        const orderIds = new Set(patches.getPatches().map(patch => patch.id));
        const payments = await this.store.paymentSnapshot({ orderIds, signal });
        signal.throwIfAborted();
        return this.database.withWriteConnection(async (db) => {
            const patched = await this.trackOrderAccess(this.apiClient.putPatches(patches), signal, db);
            try {
                return await this.storePatchedOrders(patched, payments, signal, db);
            } catch (error) {
                if (signal.aborted) {
                    // The server already committed this PATCH. A retry could duplicate an order.
                    return patched;
                }
                if (onRefreshFailure) {
                    reportCaughtException('browser.dashboard.webshop_orders_repo')(error);
                    onRefreshFailure(patched);
                    // A confirmed deletion must still close open views and replace personal data.
                    // Other orders remain blocked until their payment data can be verified.
                    const deleted = patched.filter(order => order.status === OrderStatus.Deleted);
                    if (deleted.length) {
                        await this.eventBus.sendEvent('deleted', deleted).catch(reportCaughtException('browser.dashboard.webshop_orders_repo'));
                    }
                    return deleted;
                }
                if (!patches.getPuts().length) {
                    throw error;
                }
                // The server already created the order. A retry from the editor would create another one.
                reportCaughtException('browser.dashboard.webshop_orders_repo')(error);
                return patched;
            }
        });
    }

    private async storePatchedOrders(patched: PrivateOrder[], payments: PaymentSnapshot, signal: AbortSignal, db: IDBDatabase | null) {
        const verify = new Map<string, string | null>();
        try {
            if (!db && signal.aborted) {
                throw signal.reason;
            }
            await this.store.putAll(patched, { snapshot: { ...payments, verify }, connection: db });
        } catch (e) {
            if (!signal.aborted) {
                reportCaughtException('browser.dashboard.webshop_orders_repo')(e);
            }
            // An older recovery must not acknowledge this failed PATCH, even for an already marked order.
            await this.store.invalidatePayments(patched.map(order => order.id), { baseRevision: payments.revision, payments: new Map() });
            const pendingTokens = this.store.pendingPaymentTokens();
            for (const order of patched) {
                verify.set(order.id, await this.store.paymentInvalidation(order.id, pendingTokens, undefined, signal));
            }
        }

        // The PATCH may finish after the webshop closes. Only the original session needs the tickets.
        if (!signal.aborted) {
            this.tickets.fetchAllUpdated({ signal }).catch((error: unknown) => {
                if (!isSyncCancelled(signal, error)) {
                    reportCaughtException('browser.dashboard.webshop_orders_repo')(error);
                }
            });
        }

        const accepted = verify.size ? new Map(patched.map(order => [order.id, order])) : undefined;
        if (accepted) {
            await this.verifyOrders(verify, accepted, payments.revision, signal);
        }
        if (signal.aborted) {
            return patched;
        }
        try {
            if (accepted) {
                // While one order was being verified, another may have changed in a different tab.
                await this.store.refreshSyncEvents(accepted, payments);
                patched = patched.map((order) => {
                    const current = accepted.get(order.id);
                    if (!current) {
                        throw new StalePaymentError(order.id);
                    }
                    return current;
                });
            }
            // A verification GET can overlap a failed payment write for any order in the batch.
            const markers = this.store.paymentMarkerIndex();
            await Promise.all(patched.map(order => this.store.assertPaymentCurrent(order.id, markers, undefined, signal)));
        } catch (error) {
            signal.throwIfAborted();
            // The PATCH was committed, but its results are no longer safe to publish.
            await this.eventBus.sendEvent('invalidated', []);
            throw error;
        }
        signal.throwIfAborted();
        const fetched = patched.filter(order => order.status !== OrderStatus.Deleted);
        const deleted = patched.filter(order => order.status === OrderStatus.Deleted);
        if (fetched.length) {
            await this.eventBus.sendEvent('fetched', fetched).catch(reportCaughtException('browser.dashboard.webshop_orders_repo'));
        }
        if (deleted.length) {
            await this.eventBus.sendEvent('deleted', deleted).catch(reportCaughtException('browser.dashboard.webshop_orders_repo'));
        }
        return patched;
    }

    async stream(options: {
        signal?: AbortSignal;
        callback: (data: PrivateOrder) => void;
        filter?: StamhoofdFilter;
        limit?: number;
        sortItem?: SortItem & { key: OrderIndexedDBIndex | 'id' };
        after?: IDBValidKey | null;
    }): Promise<number> {
        const decoder = new IndexBoxDecoder(PrivateOrder as Decoder<PrivateOrder>);

        return await this.streamRaw({
            ...options,
            transform: async (rawOrder: any) => {
                let order: PrivateOrder;
                try {
                    order = decoder.decode(new ObjectData(rawOrder, { version: Version, medium: EncodeMedium.Database }));
                } catch (e) {
                    // force fetch all again
                    this.apiClient.clearLastFetchedOrder().catch(console.error);
                    throw e;
                }

                return order;
            },
        });
    }

    async streamRaw<T>(options: {
        transform: (rawOrder: any) => Promise<T>;
        callback: (data: T) => void | Promise<void>;
        filter?: StamhoofdFilter;
        limit?: number;
        sortItem?: SortItem & { key: OrderIndexedDBIndex | 'id' };
        after?: IDBValidKey | null;
        ids?: string[];
        idOffset?: number;
        openTransaction?: IDBTransaction;
        signal?: AbortSignal;
    },
    ): Promise<number> {
        try {
            if (!options.openTransaction) {
                await this.store.acceptRecoveredPayments(options.signal);
                options.signal?.throwIfAborted();
            }
            return await this.store.streamRaw<T>(options);
        } catch (e) {
            if (e instanceof CallbackError || e instanceof CompilerFilterError || options.signal?.aborted) {
                throw e;
            }
            throw orderLoadingError(e);
        }
    }

    async getAllRaw(stalePayments?: Set<string>, signal?: AbortSignal): Promise<any []> {
        try {
            return await this.store.getAllRaw(stalePayments, signal);
        } catch (e) {
            signal?.throwIfAborted();
            throw orderLoadingError(e);
        }
    }

    /**
     * Get a single order from the offline database.
     */
    async get(id: string, signal?: AbortSignal): Promise<PrivateOrder | undefined> {
        return this.store.get(id, signal);
    }

    async paymentSnapshot(orders: PrivateOrder[], paymentIds: string[], signal?: AbortSignal) {
        const patched = new Set(paymentIds);
        const byOrder = new Map<string, string[]>();
        for (const order of orders) {
            const ids = order.balanceItems.flatMap(item => item.payments.map(({ payment }) => payment.id)).filter(id => patched.has(id));
            if (ids.length) {
                byOrder.set(order.id, ids);
            }
        }
        return { ...await this.store.paymentSnapshot({ beforePatch: byOrder, signal }), byOrder };
    }

    async includeStoredPaymentLinks(webshopId: string, candidates: Map<string, Set<string>>, byOrder: Map<string, string[]>, write?: PaymentWrite) {
        // A failed lookup must not prevent reconciliation of the orders already confirmed by the PATCH.
        await this.store.includeStoredPaymentLinks(webshopId, candidates, byOrder, write).catch(reportCaughtException('browser.dashboard.webshop_orders_repo'));
    }

    async refreshUnsavedPayments(orders: PrivateOrder[], signal?: AbortSignal) {
        const markers = await this.paymentMarkers(new Set(orders.map(order => order.id)), signal);
        signal?.throwIfAborted();
        if (!markers.size) {
            return;
        }
        const recovered = await this.recoverPayments(markers, signal);
        signal?.throwIfAborted();
        const pendingTokens = this.store.pendingPaymentTokens();
        for (const order of orders) {
            if (!markers.has(order.id)) {
                continue;
            }
            const fresh = recovered.get(order.id);
            if (!fresh || fresh.status === OrderStatus.Deleted || this.store.needsPaymentRefresh(order.id) || await this.store.paymentInvalidation(order.id, pendingTokens, undefined, signal)) {
                signal?.throwIfAborted();
                throw new StalePaymentError();
            }
            signal?.throwIfAborted();
            order.balanceItems = fresh.balanceItems;
        }
    }

    /** Reconcile the PATCH response and return the order IDs whose payments could not be verified. */
    async updatePayments(ids: string[], payments: Map<string, PrivatePayment>, snapshot: PaymentSnapshot, write?: PaymentWrite) {
        const signal = write?.signal;
        const { conflicts, accepted, registered } = await this.store.updatePayments(ids, payments, snapshot, write);
        const pendingTokens = this.store.pendingPaymentTokens();
        // A failed reversal in another tab leaves a shared marker but no local payment revision.
        for (const id of ids) {
            const marker = await this.store.paymentInvalidation(id, pendingTokens, undefined, signal);
            if (marker && marker !== this.store.publishedPaymentToken(id)) {
                conflicts.add(id);
            }
        }
        includeSharedPaymentOrders(conflicts, snapshot);
        if (!conflicts.size) {
            signal?.throwIfAborted();
            if (accepted.size) {
                // A newer payment in another tab can also change the order's group without a local write.
                await this.eventBus.sendEvent('fetched', [...accepted.values()]);
            } else if (ids.length) {
                // The only matching order may have been deleted in another tab.
                await this.eventBus.sendEvent('invalidated', []);
            }
            return new Set<string>();
        }

        const unresolved = new Set<string>();
        const markers = new Map<string, string | null>();
        // A recovery started before this PATCH must not acknowledge the new conflict.
        const unregistered = [...conflicts].filter(id => !registered.has(id));
        if (unregistered.length) {
            await this.store.invalidatePayments(unregistered, { baseRevision: snapshot.revision, payments: new Map() });
        }
        // Leave unresolved orders marked for the next sync if the webshop closed.
        signal?.throwIfAborted();
        const conflictTokens = this.store.pendingPaymentTokens();
        for (const id of conflicts) {
            markers.set(id, await this.store.paymentInvalidation(id, conflictTokens, undefined, signal));
            accepted.delete(id);
        }
        signal?.throwIfAborted();
        try {
            await this.verifyBatches(markers, accepted, snapshot.revision, signal);
        } catch (error) {
            signal?.throwIfAborted();
            if (isSyncAccessDenied(error)) {
                throw error;
            }
            reportCaughtException('browser.dashboard.webshop_orders_repo')(error);
        }
        signal?.throwIfAborted();

        // Another tab can reverse an earlier payment while we verify an unrelated conflict.
        await this.store.refreshSyncEvents(accepted, snapshot);
        const remainingTokens = this.store.pendingPaymentTokens();
        const patched = new Set(payments.keys());
        payments.clear();
        const fetched: PrivateOrder[] = [];
        const deleted: PrivateOrder[] = [];
        for (const id of ids) {
            const order = accepted.get(id);
            if (!order || this.store.needsPaymentRefresh(id) || await this.store.paymentInvalidation(id, remainingTokens, undefined, signal)) {
                unresolved.add(id);
                continue;
            }
            if (order.status === OrderStatus.Deleted) {
                deleted.push(order);
                continue;
            }
            fetched.push(order);
            for (const item of order.balanceItems) {
                for (const { payment } of item.payments) {
                    if (patched.has(payment.id)) {
                        payments.set(payment.id, payment);
                    }
                }
            }
        }
        signal?.throwIfAborted();
        if (fetched.length) {
            await this.eventBus.sendEvent('fetched', fetched);
        }
        signal?.throwIfAborted();
        if (deleted.length) {
            await this.eventBus.sendEvent('deleted', deleted);
        }
        signal?.throwIfAborted();
        if (unresolved.size && !fetched.length && !deleted.length) {
            await this.eventBus.sendEvent('invalidated', []);
        }
        return unresolved;
    }

    /** Call before opening a shared transaction that includes tickets and orders. */
    async acceptRecoveredPayments(signal?: AbortSignal) {
        await this.store.acceptRecoveredPayments(signal);
    }

    async acceptRecoveredPayment(id: string, signal?: AbortSignal) {
        return await this.store.acceptRecoveredPayment(id, signal);
    }

    // The row and count requests of one page can both encounter the same failed payment.
    private readonly paymentReads = new WeakMap<AbortSignal, Map<string, ReturnType<WebshopOrdersRepo['fetchAndNotify']>>>();

    recoverPayment(id: string, marker?: string | null, signal?: AbortSignal) {
        const local = this.store.localPaymentToken(id);
        if (!signal || (!marker && !local)) {
            return this.fetchAndNotify(id, marker, signal);
        }
        let reads = this.paymentReads.get(signal);
        if (!reads) {
            reads = new Map();
            this.paymentReads.set(signal, reads);
        }
        const key = JSON.stringify([id, marker, local]);
        let request = reads.get(key);
        if (!request) {
            request = this.fetchAndNotify(id, marker, signal).finally(() => reads.delete(key));
            reads.set(key, request);
        }
        return request;
    }

    async refreshBeforeFiltering(selection: StamhoofdFilter | null, signal?: AbortSignal) {
        signal?.throwIfAborted();
        const ids = await this.store.paymentMarkerIds(signal);
        if (!ids.size) {
            return;
        }
        // A newly created order can have a marker before it has an IndexedDB record.
        if (selection) {
            const matches = compileToInMemoryFilter(selection, orderIndexesInMemoryFilterCompilers);
            for (const id of ids) {
                if (!matches({ id })) {
                    ids.delete(id);
                }
            }
        }
        await this.refreshInvalidatedCandidates(ids, signal);
    }

    private async paymentMarkers(ids: ReadonlySet<string> | null, signal?: AbortSignal) {
        signal?.throwIfAborted();
        await this.store.acceptRecoveredPayments(signal);
        signal?.throwIfAborted();
        const candidates = ids ?? await this.store.paymentMarkerIds(signal);
        const markers = new Map<string, string | null>();
        const pendingTokens = this.store.pendingPaymentTokens();
        for (const id of candidates) {
            signal?.throwIfAborted();
            const marker = await this.store.paymentInvalidation(id, pendingTokens, undefined, signal);
            if (marker || this.store.needsPaymentRefresh(id)) {
                markers.set(id, marker);
            }
        }
        return markers;
    }

    async refreshInvalidatedCandidates(ids: ReadonlySet<string> | null, signal?: AbortSignal, { skipStalePayments = false } = {}) {
        const markers = await this.paymentMarkers(ids, signal);
        if (!markers.size) {
            return;
        }
        const accepted = await this.recoverPayments(markers, signal);
        if (!skipStalePayments) {
            for (const [id, marker] of markers) {
                if (!accepted.has(id)) {
                    throw new StalePaymentError(id, marker ?? undefined);
                }
            }
        }
    }

    private readonly batchReads = new WeakMap<AbortSignal, Map<string, Promise<Map<string, PrivateOrder>>>>();

    private async recoverPayments(markers: Map<string, string | null>, signal?: AbortSignal) {
        signal?.throwIfAborted();
        if (markers.size === 1) {
            const [id, marker] = [...markers][0];
            const fresh = await this.recoverPayment(id, marker, signal).catch((error) => {
                if (isSyncAccessDenied(error)) {
                    throw error;
                }
                signal?.throwIfAborted();
                reportCaughtException('browser.dashboard.webshop_orders_repo')(error);
            });
            return new Map<string, PrivateOrder>(fresh ? [[id, fresh]] : []);
        }
        if (!signal) {
            return this.recoverBatch(markers, signal);
        }
        // Only share an in-flight recovery for the same page and the same failed writes.
        let reads = this.batchReads.get(signal);
        if (!reads) {
            reads = new Map();
            this.batchReads.set(signal, reads);
        }
        const writes = [...markers].map(([id, marker]) => [id, marker, this.store.localPaymentToken(id)] as const);
        const key = JSON.stringify(writes.sort(([a], [b]) => a.localeCompare(b)));
        let request = reads.get(key);
        if (!request) {
            request = this.recoverBatch(markers, signal).finally(() => reads.delete(key));
            reads.set(key, request);
        }
        return request;
    }

    private async recoverBatch(markers: Map<string, string | null>, signal?: AbortSignal) {
        const accepted = new Map<string, PrivateOrder>();
        const snapshot = await this.store.paymentSnapshot({ orderIds: new Set(), signal });
        // Existing markers may have been cleared by another tab. A failed read must not recreate them.
        await this.verifyBatches(markers, accepted, undefined, signal).catch((error) => {
            if (isSyncAccessDenied(error)) {
                throw error;
            }
            signal?.throwIfAborted();
            reportCaughtException('browser.dashboard.webshop_orders_repo')(error);
        });
        signal?.throwIfAborted();
        await this.store.refreshSyncEvents(accepted, snapshot);
        const fetched: PrivateOrder[] = [];
        const deleted: PrivateOrder[] = [];
        const pendingTokens = this.store.pendingPaymentTokens();
        for (const id of markers.keys()) {
            signal?.throwIfAborted();
            const order = accepted.get(id);
            if (!order || this.store.needsPaymentRefresh(id) || await this.store.paymentInvalidation(id, pendingTokens, undefined, signal)) {
                accepted.delete(id);
            } else if (order.status === OrderStatus.Deleted) {
                deleted.push(order);
            } else {
                fetched.push(order);
            }
        }
        signal?.throwIfAborted();
        if (fetched.length) {
            await this.eventBus.sendEvent('fetched', fetched);
        }
        if (deleted.length) {
            await this.eventBus.sendEvent('deleted', deleted);
        }
        return accepted;
    }

    /** Streaming cannot encounter a new order whose initial write failed. */
    async hasUnresolvedPayments(signal?: AbortSignal) {
        const pendingTokens = this.store.pendingPaymentTokens();
        for (const id of await this.store.paymentMarkerIds(signal)) {
            signal?.throwIfAborted();
            if (this.store.needsPaymentRefresh(id) || await this.store.paymentInvalidation(id, pendingTokens, undefined, signal)) {
                return true;
            }
        }
        return false;
    }

    getChangeToken() {
        return this.store.getChangeToken();
    }

    async getSortedGroup(filter: StamhoofdFilter) {
        return this.store.getSortedGroup(filter);
    }

    countGroup(group: GroupLookup, ids: Set<string> | null, signal: AbortSignal) {
        return this.store.countGroup(group, ids, signal);
    }

    /** Evaluate ticket predicates without loading the orders, including orders without tickets. */
    async getTicketMatches(indexFilter: StamhoofdFilter | null, ticketFilter: StamhoofdFilter, signal: AbortSignal, candidateIds?: Iterable<string>) {
        signal.throwIfAborted();
        const lifetime = this.getSyncSignal();
        lifetime.throwIfAborted();
        const ids = candidateIds ?? (indexFilter
            ? (await this.getCandidateIds(indexFilter, { signal, count: true, allowGroupFilters: true })).ids
            : await this.store.getIndexedOrderIds(signal));
        signal.throwIfAborted();
        lifetime.throwIfAborted();
        const rows: Pick<PrivateOrderWithTickets, 'id' | 'tickets'>[] = Array.from(ids, id => ({ id, tickets: [] }));
        const matches = new Set<string>();
        if (!rows.length) {
            return matches;
        }
        await this.tickets.refreshOrders(rows, await this.database.get(), signal);
        signal.throwIfAborted();
        lifetime.throwIfAborted();
        const lookupIds = ids instanceof Set ? ids : new Set(rows.map(row => row.id));
        const test = await this.store.compileStoredFilter(ticketFilter, { allowGroupFilters: true, signals: new Set([signal]), withTickets: true, lookupIds });
        signal.throwIfAborted();
        lifetime.throwIfAborted();
        for (const row of rows) {
            if (test(row.id, row.tickets)) {
                matches.add(row.id);
            }
        }
        return matches;
    }

    async getCandidateIds(indexFilter: StamhoofdFilter, options?: CandidateOptions) {
        return this.store.getCandidateIds(indexFilter, options);
    }

    async sortIds(ids: Set<string>, sortItem: SortItem & { key: OrderIndexKey }, after: IDBValidKey | null, signal?: AbortSignal): Promise<string[]> {
        return this.store.sortIds(ids, sortItem, after, signal);
    }

    async sortGroupedIds(ids: Set<string> | null, sort: OrderSortItem[], after: IDBValidKey[] | null, signal?: AbortSignal) {
        return this.store.sortGroupedIds(ids, sort, after, signal);
    }

    async countAll() {
        return await this.store.countAll();
    }

    getIndexedOrderIds(signal?: AbortSignal) {
        return this.store.getIndexedOrderIds(signal);
    }
}

function requestResult<T>(request: IDBRequest): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result as T);
        request.onerror = () => reject(request.error);
    });
}

function firstAfter<T>(entries: T[], compare: (a: T, b: T) => number, after: T | null): number {
    if (after === null) {
        return 0;
    }
    let start = 0;
    let end = entries.length;
    while (start < end) {
        const middle = (start + end) >>> 1;
        if (compare(entries[middle], after) <= 0) {
            start = middle + 1;
        } else {
            end = middle;
        }
    }
    return start;
}

function setIndexValue(values: Map<string, IDBValidKey>, id: string, value: unknown) {
    if (isIndexableValue(value)) {
        values.set(id, value);
    } else {
        // Like IndexedDB, leave out orders without a value for the index
        values.delete(id);
    }
}

/**
 * Up to this many orders are sorted by reading their own stored index values, if the values of the whole sort index are not cached yet.
 */
const maxIdsToSortWithoutIndexValues = 100;
const statusKeys = new Set(Object.values(OrderStatus).map(status => status.toLocaleLowerCase()));

function getStatusList(filter: StamhoofdFilter) {
    if (!filter || typeof filter !== 'object' || !('status' in filter)) {
        return null;
    }
    const condition = filter.status;
    if (!condition || typeof condition !== 'object' || !('$in' in condition) || Object.keys(condition).length !== 1) {
        return null;
    }
    const statuses: unknown = condition.$in;
    if (!Array.isArray(statuses) || !statuses.every((status): status is string => typeof status === 'string' && statusKeys.has(status.toLocaleLowerCase()))) {
        return null;
    }
    return new Set(statuses.map(status => status.toLocaleLowerCase()));
}

type GroupedEntry = [IDBValidKey, IDBValidKey, string];

type SortEntry = { value: IDBValidKey; id: string };
type OrderCandidates = { ids: Set<string>; exact: boolean };
type CandidateOptions = { signal?: AbortSignal; count?: boolean; allowGroupFilters?: boolean };
type CandidateRead = {
    indexFilter: string;
    filter: StamhoofdFilter;
    token: string;
    signals: Set<AbortSignal | undefined>;
    result: Promise<OrderCandidates>;
};
type IndexReader = ReadonlySet<AbortSignal | undefined> | undefined;
type GroupLookup = NonNullable<ReturnType<typeof getGroupIndexLookup>>;
type FilterDetails = ReturnType<typeof orderFilterDetails>;
type IndexRead<Value = IDBValidKey> = {
    readers: IndexReader[];
    result: Promise<Map<string, Value>>;
};
type StoredOrder = { value: { id: string }; syncRevision?: unknown };
type PaymentWrite = { connection: IDBDatabase | null; signal: AbortSignal };

type PaymentSnapshot = {
    byOrder?: Map<string, string[]>;
    trackedOrders?: Set<string>;
    revision: number;
    unsaved: Map<string, UnsavedPaymentUpdate>;
    invalidations: Map<string, string>;
    /** Defer conflicting responses to a fresh GET outside the write transaction. */
    verify?: Map<string, string | null>;
    cleared?: Map<string, { syncRevision: number; order: PrivateOrder }>;
};

// A conflict affects every order sharing the payment, even outside the selection.
// Follow each link once, including orders that share a second payment.
function includeSharedPaymentOrders(conflicts: Set<string>, { byOrder }: PaymentSnapshot) {
    if (!conflicts.size || !byOrder || byOrder.size < 2) {
        return;
    }
    const byPayment = new Map<string, string[]>();
    for (const [orderId, paymentIds] of byOrder) {
        for (const id of paymentIds) {
            const orders = byPayment.get(id) ?? [];
            orders.push(orderId);
            byPayment.set(id, orders);
        }
    }
    for (const orderId of conflicts) {
        for (const id of byOrder.get(orderId) ?? []) {
            for (const linked of byPayment.get(id) ?? []) {
                conflicts.add(linked);
            }
            byPayment.delete(id);
        }
    }
}

// Candidate reads can gain another caller while the cursor is open.
function isActiveReader(signals: IndexReader) {
    if (!signals) {
        return true;
    }
    for (const signal of signals) {
        if (!signal?.aborted) {
            return true;
        }
    }
    return false;
}

// A deleted order has no row left to carry its sync revision. Keep deletions outside
// the range of payment IDs that a full sync reads before clearing the store.
function deletionKey(id: string) {
    return [WebshopSettingsKeys.OrdersPaymentRevision + ':deleted', id];
}

function recoveryKey(id: string) {
    return [WebshopSettingsKeys.OrdersPaymentRevision + ':recovered', id];
}

async function deletedSince(transaction: IDBTransaction, id: string, snapshot: PaymentSnapshot) {
    const settings = transaction.objectStore(WebshopSettingsStore.storeName);
    const revision = await requestResult<number | undefined>(settings.get(deletionKey(id)));
    return revision !== undefined && revision > snapshot.revision;
}

async function paymentRevisions(transaction: IDBTransaction, id: string) {
    const settings = transaction.objectStore(WebshopSettingsStore.storeName);
    const saved = await requestResult<Map<string, number> | number | undefined>(settings.get([WebshopSettingsKeys.OrdersPaymentRevision, id]));
    // Older versions only recorded a single revision for the order.
    return saved instanceof Map ? saved : new Map<string, number>();
}

function samePayment(a: PrivatePayment, b: PrivatePayment) {
    if (a.status !== b.status || a.method !== b.method) {
        return false;
    }
    // Payment PATCHes return PaymentGeneral. Compare only the fields stored on orders,
    // using their stable encoding so dates and nested settlements compare by value.
    const encode = (payment: PrivatePayment) => {
        const stored = payment.static === PrivatePayment ? payment : PrivatePayment.create(payment);
        return JSON.stringify(stored.encode({ version: Version, medium: EncodeMedium.Database }));
    };
    return encode(a) === encode(b);
}

function canReplacePayment(snapshot: PaymentSnapshot | undefined, revisions: Map<string, number>, orderId: string, paymentId: string, pending?: PrivatePayment) {
    return (revisions.get(paymentId) ?? 0) <= (snapshot?.revision ?? 0)
        && (!pending || snapshot?.unsaved.get(orderId)?.payments.get(paymentId) === pending);
}

function isStoredOrder(record: unknown): record is StoredOrder {
    if (!record || typeof record !== 'object' || !('value' in record)) {
        return false;
    }
    const value = record.value;
    return !!value && typeof value === 'object' && 'id' in value && typeof value.id === 'string';
}

/**
 * Responsible for offline storage of webshop orders.
 */
export class OrdersStore {
    static readonly storeName: WebshopStoreName = 'orders';
    private readonly database: WebshopDatabase;

    /**
     * Per index ('id' for the order ids): the stored index value of every order in that index, by order id. Read without loading
     * any order data. Only valid while the stored change token still equals indexValuesToken.
     */
    private readonly indexValues = new Map<OrderIndexKey, Map<string, IDBValidKey>>();
    private indexValuesToken: string | null = null;
    private filterDetails?: IndexRead<FilterDetails> & { token: string };
    private readonly indexReads = new Map<OrderIndexKey, IndexRead>();

    // Group headings use different filters. Keep the page's set identity for the cached sort.
    private pageCandidates: CandidateRead | null = null;
    private countCandidates: CandidateRead | null = null;
    private groupCounts?: { index: OrderIndexedDBIndex; ids: Set<string>; token: string; counts: Map<string, number> };

    /**
     * The last candidate ids that sortIds sorted, so the next pages of the same sort only need to find where they start.
     */
    private lastGrouped: { group: OrderIndexKey; ranges: Map<string, { start: number; count: number }>; ids: Set<string> | null; sortKey: string; token: string; entries: GroupedEntry[]; sortedIds: string[] } | null = null;
    private lastSorted: { ids: Set<string>; sortKey: string; token: string; entries: SortEntry[] } | null = null;

    constructor({ database }: { database: WebshopDatabase }) {
        this.database = database;
    }

    private clearIndexValues() {
        this.indexValues.clear();
        this.indexValuesToken = null;
        this.filterDetails = undefined;
        this.pageCandidates = null;
        this.countCandidates = null;
        this.lastSorted = null;
        this.lastGrouped = null;
        this.groupCounts = undefined;
    }

    reset() {
        this.clearIndexValues();
    }

    close() {
        this.clearIndexValues();
    }

    /**
     * The stored change token (see WebshopSettingsKeys.OrdersChangeToken). Stores one first if there is none yet, so the
     * index values of orders that were stored before tokens existed can be cached too.
     */
    async getChangeToken(): Promise<string> {
        const db = await this.database.get();
        const transaction = db.transaction([WebshopSettingsStore.storeName], 'readonly');
        const token = await requestResult<string | undefined>(transaction.objectStore(WebshopSettingsStore.storeName).get(WebshopSettingsKeys.OrdersChangeToken));
        if (token !== undefined) {
            return token;
        }

        return await new Promise<string>((resolve, reject) => {
            const transaction = db.transaction([WebshopSettingsStore.storeName], 'readwrite');
            const settings = transaction.objectStore(WebshopSettingsStore.storeName);
            const request = settings.get(WebshopSettingsKeys.OrdersChangeToken);
            let token: string;
            request.onsuccess = () => {
                token = (request.result as string | undefined) ?? uuidv4();
                settings.put(token, WebshopSettingsKeys.OrdersChangeToken);
            };
            transaction.oncomplete = () => resolve(token);
            transaction.onerror = () => reject(transaction.error);
        });
    }

    /**
     * Stores a new change token in the transaction of a write, and keeps the cached index values if the write is the only
     * change since they were read: applyToIndexValues then brings them up to date. Otherwise they are cleared.
     */
    private replaceChangeToken(transaction: IDBTransaction, applyToIndexValues: () => void) {
        const settings = transaction.objectStore(WebshopSettingsStore.storeName);
        const newToken = uuidv4();
        let previousToken: string | undefined;

        const request = settings.get(WebshopSettingsKeys.OrdersChangeToken);
        request.onsuccess = () => {
            previousToken = request.result as string | undefined;
        };
        settings.put(newToken, WebshopSettingsKeys.OrdersChangeToken);
        settings.put(newToken, WebshopSettingsKeys.OrderFilterDetailsToken);

        transaction.addEventListener('complete', () => {
            if (this.indexValuesToken === null || previousToken !== this.indexValuesToken) {
                this.clearIndexValues();
                return;
            }
            applyToIndexValues();
            this.indexValuesToken = newToken;
        });
    }

    /**
     * The ids of the orders that can match the indexFilter, which may only read the keys of orderIndexesInMemoryFilterCompilers.
     * Only reads stored index values, so this is much faster than visiting every order.
     *
     * exact is false if the ids can also contain orders that do not match.
     */
    async getCandidateIds(indexFilter: StamhoofdFilter, { signal, count, allowGroupFilters = false }: CandidateOptions = {}): Promise<OrderCandidates> {
        signal?.throwIfAborted();
        const key = JSON.stringify([allowGroupFilters, indexFilter]);
        const token = await this.getChangeToken();
        signal?.throwIfAborted();

        // A count and a page with the same filter can still share an in-flight read.
        let read = [this.pageCandidates, this.countCandidates].find(entry => entry?.indexFilter === key && entry.token === token);
        if (!read) {
            const signals = new Set([signal]);
            read = { indexFilter: key, filter: indexFilter, token, signals, result: this.readCandidateIds(indexFilter, token, signals, allowGroupFilters) };
        } else {
            read.signals.add(signal);
        }
        if (count) {
            this.countCandidates = read;
        } else {
            this.pageCandidates = read;
        }

        let result: OrderCandidates;
        try {
            result = await read.result;
        } catch (error) {
            if (this.pageCandidates?.result === read.result) {
                this.pageCandidates = null;
            }
            if (this.countCandidates?.result === read.result) {
                this.countCandidates = null;
            }
            throw error;
        } finally {
            read.signals.delete(signal);
        }
        signal?.throwIfAborted();
        return result;
    }

    private async readCandidateIds(indexFilter: StamhoofdFilter, token: string, signals: ReadonlySet<AbortSignal | undefined>, allowGroupFilters: boolean): Promise<OrderCandidates> {
        const conjuncts = getFilterConjuncts(indexFilter);
        let lookupIds: Set<string> | null = null;
        for (const conjunct of conjuncts) {
            const lookup = getExactIndexLookup(conjunct);
            if (!lookup) {
                continue;
            }
            lookupIds = await this.lookupIds(lookup);
            if (!allowGroupFilters || conjuncts.length === 1 || !lookupIds.size) {
                return { ids: lookupIds, exact: conjuncts.length === 1 || !lookupIds.size };
            }

            // Intersect primary keys before sorting. Reading the stored sort values
            // of a small lookup would otherwise load hidden orders in full.
            const remaining: StamhoofdFilter[] = [];
            const statusCached = this.indexValuesToken === token && this.indexValues.has(OrderIndexedDBIndex.Status);
            // Resolve specific groups before checking older indexes for missing keys.
            const filters = conjuncts.filter(other => other !== conjunct).map(other => ({ other, group: getGroupIndexLookup(other) }));
            filters.sort((a, b) => Number(a.group?.key === '') - Number(b.group?.key === ''));
            for (const { other, group } of filters) {
                const intersection = group ?? getExactIndexLookup(other, true);
                const statuses = !statusCached && lookupIds.size <= maxIdsToSortWithoutIndexValues ? getStatusList(other) : null;
                if (!intersection && !statuses) {
                    remaining.push(other);
                    continue;
                }
                const members = intersection ? await this.lookupGroupMembers(intersection, lookupIds, signals) : await this.lookupStatuses(statuses!, lookupIds, signals);
                if (group?.key === '' && nullableGroupIndexes.has(group.index) && members.size < lookupIds.size) {
                    await this.includeMissingGroupKeys(group.index, lookupIds, members, token, signals);
                }
                for (const id of lookupIds) {
                    if (members.has(id) === (group?.exclude ?? false)) {
                        lookupIds.delete(id);
                    }
                }
                if (!lookupIds.size) {
                    break;
                }
            }
            if (!remaining.length || !lookupIds.size) {
                return { ids: lookupIds, exact: true };
            }
            indexFilter = { $and: remaining };
            break;
        }

        if (allowGroupFilters && getIndexKeysOfFilter(indexFilter, true)?.has('details')) {
            // Recover missing details only for orders matching all independent index conditions.
            // Keep mixed alternatives together, since the details can satisfy the entire $or.
            const indexed: StamhoofdFilter[] = [];
            const details: StamhoofdFilter[] = [];
            for (const part of getFilterConjuncts(indexFilter)) {
                const keys = getIndexKeysOfFilter(part, true);
                if (keys && !keys.has('details')) {
                    indexed.push(part);
                } else {
                    details.push(part);
                }
            }
            if (indexed.length) {
                const [ids, matches] = await Promise.all([
                    lookupIds ?? this.getIndexValues('id', token, signals),
                    this.compileStoredFilter({ $and: indexed }, { allowGroupFilters, signals, token, lookupIds }),
                ]);
                const matching = new Set<string>();
                for (const id of ids.keys()) {
                    if (matches(id)) {
                        matching.add(id);
                    }
                }
                if (!matching.size) {
                    return { ids: matching, exact: true };
                }
                // A full read can still share the page's detail index with the headings.
                if (lookupIds || matching.size !== ids.size) {
                    lookupIds = matching;
                }
                indexFilter = { $and: details };
            }
        }

        const [ids, test] = await Promise.all([
            lookupIds ?? this.getIndexValues('id', token, signals),
            this.compileStoredFilter(indexFilter, { allowGroupFilters, signals, token, lookupIds }),
        ]);
        if (!isActiveReader(signals)) {
            throw new DOMException('Order candidate read cancelled', 'AbortError');
        }
        const candidates = new Set<string>();
        for (const id of ids.keys()) {
            if (test(id)) {
                candidates.add(id);
            }
        }
        return { ids: candidates, exact: true };
    }

    private async filterDetailsVersion(settings: IDBObjectStore) {
        // Older tabs only advance the order token. In that case even existing details may be stale.
        const [token, detailsToken] = await Promise.all([
            requestResult<string | undefined>(settings.get(WebshopSettingsKeys.OrdersChangeToken)),
            requestResult<string | undefined>(settings.get(WebshopSettingsKeys.OrderFilterDetailsToken)),
        ]);
        return { token, current: token !== undefined && token === detailsToken };
    }

    private async getFilterDetails(token: string, signals: IndexReader, lookupIds: Set<string> | null) {
        // Pages and headings use different filters but the same underlying details.
        const cached = this.filterDetails;
        if (cached?.token === token) {
            if (cached.readers.length) {
                cached.readers.push(signals);
            }
            return cached.result;
        }
        const readers = [signals];
        const result = this.readFilterDetails(readers, lookupIds);
        if (lookupIds) {
            return result;
        }
        this.filterDetails = { token, readers, result };
        try {
            return await result;
        } catch (error) {
            if (this.filterDetails?.result === result) {
                this.filterDetails = undefined;
            }
            throw error;
        } finally {
            readers.length = 0;
        }
    }

    private async readFilterDetails(readers: IndexReader[], lookupIds: Set<string> | null) {
        const db = await this.database.get();
        const transaction = db.transaction([OrdersStore.storeName, WebshopSettingsStore.storeName], 'readonly');
        const settings = transaction.objectStore(WebshopSettingsStore.storeName);
        const orders = transaction.objectStore(OrdersStore.storeName);
        const byId = new Map<string, FilterDetails>();
        const missing: string[] = [];
        const { token, current } = await this.filterDetailsVersion(settings);
        if (!current) {
            const ids = lookupIds ?? await requestResult<string[]>(orders.getAllKeys());
            for (const id of ids) {
                missing.push(id);
            }
        } else if (lookupIds && (lookupIds.size <= maxIdsToSortWithoutIndexValues || lookupIds.size * 2 < await requestResult<number>(orders.count()))) {
            // Like ticket refreshes, avoid a full read when fewer than half the orders can match.
            await Promise.all([...lookupIds].map(async (id) => {
                const details = await requestResult<FilterDetails | undefined>(settings.get([WebshopSettingsKeys.OrderFilterDetails, id]));
                if (details) {
                    byId.set(id, details);
                } else {
                    missing.push(id);
                }
            }));
        } else {
            const [details, ids] = await Promise.all([
                requestResult<FilterDetails[]>(settings.getAll(detailRange())),
                lookupIds ?? requestResult<string[]>(orders.getAllKeys()),
            ]);
            for (const detail of details) {
                byId.set(detail.id, detail);
            }
            for (const id of ids) {
                if (!byId.has(id)) {
                    missing.push(id);
                }
            }
        }
        if (missing.length) {
            if (!readers.some(isActiveReader)) {
                throw new DOMException('Order detail read cancelled', 'AbortError');
            }
            await Promise.all(missing.map(async (id) => {
                const stored = await this.readOrder(id, transaction);
                if (stored) {
                    byId.set(id, orderFilterDetails(stored.order));
                }
            }));
            if (token) {
                await this.storeRecoveredDetails(db, token, missing, byId).catch(reportCaughtException('browser.dashboard.webshop_orders_repo'));
            }
        }
        return byId;
    }

    private async storeRecoveredDetails(db: IDBDatabase, token: string, missing: string[], byId: Map<string, FilterDetails>) {
        // A write in another tab may have replaced or deleted the orders since the read.
        const transaction = db.transaction(WebshopSettingsStore.storeName, 'readwrite');
        const settings = transaction.objectStore(WebshopSettingsStore.storeName);
        const version = await this.filterDetailsVersion(settings);
        if (version.token !== token) {
            return;
        }
        if (!version.current) {
            settings.delete(detailRange());
            settings.put(token, WebshopSettingsKeys.OrderFilterDetailsToken);
        }
        for (const id of missing) {
            const details = byId.get(id);
            if (details) {
                settings.put(details, [WebshopSettingsKeys.OrderFilterDetails, id]);
            }
        }
        await new Promise<void>((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error);
        });
    }

    async compileStoredFilter(filter: StamhoofdFilter, { allowGroupFilters, signals, token, lookupIds = null, withTickets = false }: {
        allowGroupFilters: boolean;
        signals: IndexReader;
        token?: string;
        lookupIds?: Set<string> | null;
        withTickets?: boolean;
    }) {
        const keys = getIndexKeysOfFilter(filter, allowGroupFilters, withTickets);
        if (!keys) {
            throw new Error('The index filter reads keys without stored index values');
        }
        const test = compileToInMemoryFilter(filter, orderIndexesInMemoryFilterCompilers);
        const indexKeys = [...keys].filter(key => key !== 'id' && key !== 'details' && key !== 'tickets');
        if (!token && (indexKeys.length || keys.has('details'))) {
            token = await this.getChangeToken();
        }
        const [keyValues, details] = await Promise.all([
            indexKeys.length ? this.getIndexValuesForIds(indexKeys, allowGroupFilters ? null : lookupIds, token!, signals) : [],
            keys.has('details') ? this.getFilterDetails(token!, signals, lookupIds) : undefined,
        ]);
        const indexes: Record<string, unknown> = {};
        const ticketOrder = withTickets ? PrivateOrderWithTickets.create({}) : undefined;
        return (id: string, tickets?: PrivateOrderWithTickets['tickets']) => {
            indexes.id = id;
            if (details) {
                const detail = details.get(id);
                if (!detail) {
                    return false;
                }
                indexes.data = detail.data;
                indexes.payments = detail.payments;
            }
            if (ticketOrder && tickets) {
                ticketOrder.tickets = tickets;
                indexes.tickets = tickets;
                indexes.ticketScanStatus = ticketOrder.ticketScanStatus;
                indexes.ticketScannedAt = ticketOrder.ticketScannedAt;
            }
            for (const [i, key] of indexKeys.entries()) {
                const value = keyValues[i].get(id);
                // Older records may omit a key that the index encoder now stores with its default value.
                const missing = (value === '' && nullableGroupIndexes.has(key)) || (value === 0 && nullableDateIndexes.has(key));
                indexes[key] = missing ? null : value ?? null;
            }
            return test(indexes);
        };
    }

    private async includeMissingGroupKeys(index: OrderIndexedDBIndex, candidates: Set<string>, members: Set<string>, token: string, signals: IndexReader) {
        let values = this.indexValuesToken === token ? this.indexValues.get(index) : undefined;
        if (!values) {
            // Each order has at most one key. Only older stores can omit a key instead of storing ''.
            const db = await this.database.get();
            const store = db.transaction(OrdersStore.storeName, 'readonly').objectStore(OrdersStore.storeName);
            const [total, indexed] = await Promise.all([requestResult(store.count()), requestResult(store.index(index).count())]);
            if (total === indexed) {
                return;
            }
            values = await this.getIndexValues(index, token, signals);
        }
        for (const id of candidates) {
            if (!values.has(id)) {
                members.add(id);
            }
        }
    }

    private async lookupIds(lookup: OrderIndexLookup): Promise<Set<string>> {
        const db = await this.database.get();
        return await new Promise<Set<string>>((resolve, reject) => {
            const request = db.transaction([OrdersStore.storeName], 'readonly').objectStore(OrdersStore.storeName).index(lookup.index).getAllKeys(IDBKeyRange.only(lookup.key));
            request.onsuccess = () => resolve(new Set(request.result as string[]));
            request.onerror = () => reject(request.error);
        });
    }

    private async lookupStatuses(statuses: Set<string>, candidates: Set<string>, signals: IndexReader) {
        const matches = new Set<string>();
        for (const key of statuses) {
            const members = await this.lookupGroupMembers({ index: OrderIndexedDBIndex.Status, key }, candidates, signals);
            for (const id of members) {
                matches.add(id);
            }
            if (matches.size === candidates.size) {
                break;
            }
        }
        return matches;
    }

    /** Seek directly to each candidate within one group, without reading its orders or enumerating all its keys. */
    private async lookupGroupMembers(group: OrderIndexLookup, candidates: Set<string>, signals: IndexReader): Promise<Set<string>> {
        if (!isActiveReader(signals)) {
            throw new DOMException('Order group read cancelled', 'AbortError');
        }
        const ids = [...candidates].sort();
        const members = new Set<string>();
        const db = await this.database.get();
        if (!isActiveReader(signals)) {
            throw new DOMException('Order group read cancelled', 'AbortError');
        }
        const index = db.transaction([OrdersStore.storeName], 'readonly').objectStore(OrdersStore.storeName).index(group.index);
        if (ids.length === 1) {
            // A single match at or before the first key needs no cursor.
            const first = await requestResult<string | undefined>(index.getKey(group.key));
            if (first === undefined || first > ids[0]) {
                return members;
            }
            if (first === ids[0]) {
                members.add(first);
                return members;
            }
        }
        return new Promise((resolve, reject) => {
            if (!isActiveReader(signals)) {
                reject(new DOMException('Order group read cancelled', 'AbortError'));
                return;
            }
            const request = index.openKeyCursor(IDBKeyRange.only(group.key));
            let i = 0;
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                if (!isActiveReader(signals)) {
                    reject(new DOMException('Order group read cancelled', 'AbortError'));
                    return;
                }
                const cursor = request.result;
                if (cursor) {
                    // A seek can land beyond several ids that are not in this group.
                    const id = cursor.primaryKey as string;
                    while (i < ids.length && ids[i] < id) {
                        i++;
                    }
                    if (ids[i] === id) {
                        members.add(id);
                        i++;
                    }
                    if (i < ids.length) {
                        cursor.continuePrimaryKey(group.key, ids[i]);
                        return;
                    }
                }
                resolve(members);
            };
        });
    }

    /**
     * Sorts the ids in the order a cursor on the index of the sortItem visits them: by index value, then by id.
     * Like that cursor, it leaves out orders that are not in the index (e.g. without a number).
     *
     * @param after only keep the orders the cursor visits after the order with this key ([index value, id], or the id when sorting on id)
     */
    async sortIds(ids: Set<string>, sortItem: SortItem & { key: OrderIndexKey }, after: IDBValidKey | null, signal?: AbortSignal): Promise<string[]> {
        signal?.throwIfAborted();
        const direction = sortItem.order === SortItemDirection.DESC ? -1 : 1;
        const compare = (a: SortEntry, b: SortEntry) => {
            const c = compareIndexKeys(a.value, b.value);
            return direction * (c !== 0 ? c : (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)));
        };

        const token = await this.getChangeToken();
        signal?.throwIfAborted();
        const sortKey = sortItem.key + ' ' + direction;
        let entries: SortEntry[];

        if (this.lastSorted && toRaw(this.lastSorted.ids) === toRaw(ids) && this.lastSorted.sortKey === sortKey && this.lastSorted.token === token) {
            entries = this.lastSorted.entries;
        } else {
            const [values] = await this.getIndexValuesForIds([sortItem.key], ids, token, new Set([signal]));
            signal?.throwIfAborted();

            entries = [];
            for (const id of ids) {
                const value = values.get(id);
                if (value !== undefined) {
                    entries.push({ value, id });
                }
            }
            entries.sort(compare);
            this.lastSorted = { ids, sortKey, token, entries };
        }

        const cursor = after as IDBValidKey[];
        const afterEntry = after === null ? null : sortItem.key === 'id' ? { value: after, id: after as string } : { value: cursor[0], id: cursor[1] as string };
        return entries.slice(firstAfter(entries, compare, afterEntry)).map(e => e.id);
    }

    private async getIndexValuesForIds(keys: OrderIndexKey[], ids: Set<string> | null, token: string, signals?: IndexReader) {
        if (!keys.length) {
            return [];
        }
        const cached = this.indexValuesToken === token && keys.every(key => this.indexValues.has(key));
        if (ids && ids.size <= maxIdsToSortWithoutIndexValues && !cached && !keys.includes('id')) {
            return this.readStoredIndexValues(ids, keys);
        }
        return Promise.all(keys.map(key => this.getIndexValues(key, token, signals)));
    }

    async countGroup(group: GroupLookup, ids: Set<string> | null, signal: AbortSignal) {
        signal.throwIfAborted();
        if (!ids) {
            const db = await this.database.get();
            signal.throwIfAborted();
            const store = db.transaction(OrdersStore.storeName, 'readonly').objectStore(OrdersStore.storeName);
            const index = store.index(group.index);
            const count = requestResult<number>(index.count(group.key));
            if (group.key === '' && nullableGroupIndexes.has(group.index)) {
                // Older orders can omit the empty key altogether.
                const [empty, total, indexed] = await Promise.all([count, requestResult<number>(store.count()), requestResult<number>(index.count())]);
                return empty + total - indexed;
            }
            return count;
        }

        const token = await this.getChangeToken();
        const values = await this.getIndexValues(group.index, token, new Set([signal]));
        signal.throwIfAborted();
        // Candidate sets are shared by all headings of the same filter and order version.
        const cached = this.groupCounts;
        if (cached?.token === token && cached.index === group.index && toRaw(cached.ids) === toRaw(ids)) {
            return cached.counts.get(group.key) ?? 0;
        }
        const counts = new Map<string, number>();
        for (const id of ids) {
            const value = values.get(id) ?? '';
            if (typeof value === 'string') {
                counts.set(value, (counts.get(value) ?? 0) + 1);
            }
        }
        this.groupCounts = { index: group.index, token, ids, counts };
        return counts.get(group.key) ?? 0;
    }

    /** Reuse a sorted page only if the count adds exactly one heading to its filter. */
    async getSortedGroup(filter: StamhoofdFilter) {
        const sorted = this.lastGrouped;
        if (!sorted) {
            return;
        }
        const parts = getFilterConjuncts(filter);
        // The search predicate follows the heading, while table filters precede it.
        const position = parts.findLastIndex((part) => {
            const lookup = getGroupIndexLookup(part);
            return lookup && !lookup.exclude && lookup.index === sorted.group;
        });
        if (position === -1) {
            return;
        }
        const lookup = getGroupIndexLookup(parts.splice(position, 1)[0])!;
        if (sorted.ids) {
            const page = this.pageCandidates;
            if (!page || page.token !== sorted.token) {
                return;
            }
            // Collapsing other groups leaves the requested range intact. A collapsed
            // heading itself still needs its uncollapsed count.
            const relevant = getFilterConjuncts(page.filter).filter((part) => {
                const excluded = getGroupIndexLookup(part);
                return !excluded?.exclude || excluded.index !== lookup.index || excluded.key === lookup.key;
            });
            if (JSON.stringify(relevant) !== JSON.stringify(parts)) {
                return;
            }
            const candidates = await page.result;
            if (!candidates.exact || toRaw(candidates.ids) !== toRaw(sorted.ids)) {
                return;
            }
        } else if (parts.length) {
            return;
        }
        if (sorted.token === await this.getChangeToken()) {
            const { start, count } = sorted.ranges.get(lookup.key) ?? { start: 0, count: 0 };
            return { count, ids: () => sorted.sortedIds.slice(start, start + count) };
        }
    }

    async sortGroupedIds(ids: Set<string> | null, sort: OrderSortItem[], after: IDBValidKey[] | null, signal?: AbortSignal) {
        signal?.throwIfAborted();
        if (ids?.size === 0) {
            return { ids: [], idOffset: 0, cursorFor: () => null };
        }
        const token = await this.getChangeToken();
        signal?.throwIfAborted();
        const methodRanks = getMethodRanks(sort[0].key);
        const sortKey = JSON.stringify([sort, methodRanks ? [...methodRanks.keys()] : null]);
        const compare = (a: IDBValidKey[], b: IDBValidKey[]) => {
            for (const [i, item] of sort.entries()) {
                const c = compareIndexKeys(a[i], b[i]);
                if (c !== 0) {
                    return item.order === SortItemDirection.DESC ? -c : c;
                }
            }
            return 0;
        };

        let entries: GroupedEntry[];
        let sortedIds: string[];
        if (this.lastGrouped && toRaw(this.lastGrouped.ids) === toRaw(ids) && this.lastGrouped.sortKey === sortKey && this.lastGrouped.token === token) {
            entries = this.lastGrouped.entries;
            sortedIds = this.lastGrouped.sortedIds;
        } else {
            const keys = [...new Set([sort[0].key, sort[1].key])];
            const signals = new Set([signal]);
            const [[groups, rows = groups], all] = await Promise.all([
                this.getIndexValuesForIds(keys, ids, token, signals),
                ids ?? this.getIndexValues('id', token, signals),
            ]);
            signal?.throwIfAborted();
            entries = [];
            for (const id of all.keys()) {
                entries.push([groupedOrderKey(sort[0].key, groups.get(id), methodRanks), rows.get(id) ?? [], id]);
            }
            entries.sort(compare);
            // Ticket filters still need to inspect each order, but only within this group's range.
            const ranges = new Map<string, { start: number; count: number }>();
            sortedIds = entries.map((entry, start) => {
                const id = entry[2];
                const value = groups.get(id);
                if (typeof value === 'string' || (value === undefined && nullableGroupIndexes.has(sort[0].key))) {
                    const key = value ?? '';
                    const range = ranges.get(key);
                    if (range) {
                        range.count++;
                    } else {
                        ranges.set(key, { start, count: 1 });
                    }
                }
                return id;
            });
            this.lastGrouped = { group: sort[0].key, ranges, ids, sortKey, token, entries, sortedIds };
        }

        const idOffset = firstAfter(entries, compare, after);
        return {
            ids: sortedIds,
            idOffset,
            cursorFor: (id: string) => entries[sortedIds.indexOf(id, idOffset)],
        };
    }

    /**
     * The index values of these orders, read from their records.
     */
    private async readStoredIndexValues(ids: Set<string>, keys: OrderIndexKey[]) {
        const db = await this.database.get();
        const values = keys.map(() => new Map<string, IDBValidKey>());

        await new Promise<void>((resolve, reject) => {
            const transaction = db.transaction([OrdersStore.storeName], 'readonly');
            const objectStore = transaction.objectStore(OrdersStore.storeName);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);

            for (const id of ids) {
                const request = objectStore.get(id);
                request.onsuccess = () => {
                    for (const [i, key] of keys.entries()) {
                        const value: unknown = request.result?.indexes?.[key];
                        if (isIndexableValue(value)) {
                            values[i].set(id, value);
                        }
                    }
                };
            }
        });

        return values;
    }

    async getIndexedOrderIds(signal?: AbortSignal) {
        const ids = await this.getIndexValues('id', await this.getChangeToken(), new Set([signal]));
        return ids.keys();
    }

    /**
     * @param token the current change token, which the cached values have to match
     */
    private async getIndexValues(index: OrderIndexKey, token: string, signals?: IndexReader): Promise<Map<string, IDBValidKey>> {
        const cached = this.indexValues.get(index);
        if (cached && this.indexValuesToken === token) {
            return cached;
        }

        const pending = this.indexReads.get(index);
        if (pending) {
            pending.readers.push(signals);
            return pending.result;
        }

        const readers = [signals];
        const result = this.readIndexValues(index, readers).finally(() => {
            this.indexReads.delete(index);
        });
        this.indexReads.set(index, { readers, result });
        return result;
    }

    private async readIndexValues(index: OrderIndexKey, readers: IndexReader[]): Promise<Map<string, IDBValidKey>> {
        const db = await this.database.get();
        if (!readers.some(isActiveReader)) {
            throw new DOMException('Order index read cancelled', 'AbortError');
        }
        const values = new Map<string, IDBValidKey>();

        // One transaction, so the token belongs to exactly these values
        const transaction = db.transaction([OrdersStore.storeName, WebshopSettingsStore.storeName], 'readonly');
        const tokenPromise = requestResult<string | undefined>(transaction.objectStore(WebshopSettingsStore.storeName).get(WebshopSettingsKeys.OrdersChangeToken));

        const cursorPromise = new Promise<void>((resolve, reject) => {
            const objectStore = transaction.objectStore(OrdersStore.storeName);
            const request = (index === 'id' ? objectStore : objectStore.index(index)).openKeyCursor();
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                const cursor = request.result;
                if (!cursor) {
                    resolve();
                    return;
                }
                if (!readers.some(isActiveReader)) {
                    reject(new DOMException('Order index read cancelled', 'AbortError'));
                    return;
                }
                values.set(cursor.primaryKey as string, cursor.key);
                cursor.continue();
            };
        });

        const [token] = await Promise.all([tokenPromise, cursorPromise]);
        if (token !== undefined) {
            if (this.indexValuesToken !== token) {
                this.indexValues.clear();
                this.indexValuesToken = token;
            }
            this.indexValues.set(index, values);
        }
        return values;
    }

    private updateIndexValues(order: PrivateOrder) {
        if (this.indexValues.size === 0) {
            return;
        }

        const indexes = order.status === OrderStatus.Deleted ? null : getPrivateOrderIndexes(order);
        for (const [index, values] of this.indexValues) {
            setIndexValue(values, order.id, index === 'id' ? (indexes && order.id) : indexes?.[index]);
        }
    }

    async delete(id: string): Promise<void> {
        await this.putAll([PrivateOrder.create({ id, status: OrderStatus.Deleted })]);
    }

    async get(id: string, signal?: AbortSignal): Promise<PrivateOrder | undefined> {
        signal?.throwIfAborted();
        await this.acceptRecoveredPayment(id, signal);
        signal?.throwIfAborted();
        await this.assertPaymentCurrent(id, undefined, undefined, signal);
        signal?.throwIfAborted();
        return (await this.readOrder(id))?.order;
    }

    async assertPaymentCurrent(id: string, markers = this.paymentMarkerIndex(), transaction?: IDBTransaction, signal?: AbortSignal) {
        const marker = markers.markerIds?.has(id) === false ? null : await this.paymentInvalidation(id, markers.pendingTokens, transaction, signal);
        if (marker || this.needsPaymentRefresh(id)) {
            throw new StalePaymentError(id, marker ?? undefined);
        }
    }

    private async readOrder(id: string, openTransaction?: IDBTransaction) {
        const rawItem = await this.database.getItemFromStore({ storeName: OrdersStore.storeName, id, openTransaction });
        return rawItem ? this.decodeStoredOrder(rawItem) : undefined;
    }

    private decodeStoredOrder(record: unknown) {
        if (!isStoredOrder(record)) {
            throw new Error('Invalid stored order');
        }
        const decoder = new IndexBoxDecoder(PrivateOrder as Decoder<PrivateOrder>);
        const order = decoder.decode(new ObjectData(record, { version: Version, medium: EncodeMedium.Database }));
        const syncRevision = typeof record.syncRevision === 'number' ? record.syncRevision : 0;
        return { order, syncRevision };
    }

    /** A payment can change on an earlier page while the next page is still in flight. */
    async refreshSyncEvents(accepted: Map<string, PrivateOrder>, snapshot: PaymentSnapshot) {
        const db = await this.database.get();
        const transaction = db.transaction([OrdersStore.storeName, WebshopSettingsStore.storeName], 'readonly');
        const settings = transaction.objectStore(WebshopSettingsStore.storeName);
        const revision = await requestResult<number | undefined>(settings.get(WebshopSettingsKeys.OrdersPaymentRevision));
        // Each uninterrupted page advanced the snapshot in its write transaction.
        if ((revision ?? 0) <= snapshot.revision) {
            return;
        }

        const ids = [...accepted.keys()];
        const batchSize = 100;
        for (let i = 0; i < ids.length; i += batchSize) {
            await Promise.all(ids.slice(i, i + batchSize).map(async (id) => {
                const stored = await this.readOrder(id, transaction);
                if (stored) {
                    accepted.set(id, stored.order);
                    return;
                }
                const order = accepted.get(id)!;
                if (order.status === OrderStatus.Deleted || await deletedSince(transaction, id, snapshot)) {
                    order.status = OrderStatus.Deleted;
                } else {
                    // A concurrent full sync cleared the row.
                    accepted.delete(id);
                }
            }));
        }
    }

    private pendingPayments(ids: Iterable<string>) {
        const pending = this.database.unsavedPayments;
        const result = new Map<string, UnsavedPaymentUpdate>();
        if (pending.size) {
            for (const id of ids) {
                const update = pending.get(id);
                if (update) {
                    result.set(id, update);
                }
            }
        }
        return result;
    }

    /** Payment timestamps only distinguish seconds. Take the revision before any request that can return payments. */
    async paymentSnapshot({ beforePatch, verificationIds, orderIds, signal }: {
        signal?: AbortSignal;
        beforePatch?: Map<string, string[]>;
        verificationIds?: string[];
        orderIds?: Set<string>;
    } = {}): Promise<PaymentSnapshot> {
        const targets = verificationIds ?? orderIds;
        const unsaved = targets ? this.pendingPayments(targets) : new Map(this.database.unsavedPayments);
        const invalidations = new Map<string, string>();
        // Verification already captured the markers before taking this snapshot.
        if (!beforePatch && !verificationIds) {
            // Other tabs share the marker, but not the in-memory map of failed payment writes.
            const pendingTokens = this.pendingPaymentTokens();
            for (const id of orderIds ?? unsaved.keys()) {
                signal?.throwIfAborted();
                const marker = await this.paymentInvalidation(id, pendingTokens, undefined, signal);
                if (marker) {
                    invalidations.set(id, marker);
                }
            }
        }
        signal?.throwIfAborted();
        try {
            const db = await this.database.get();
            signal?.throwIfAborted();
            const settings = db.transaction(WebshopSettingsStore.storeName, beforePatch ? 'readwrite' : 'readonly').objectStore(WebshopSettingsStore.storeName);
            const key = WebshopSettingsKeys.OrdersPaymentRevision;
            const revision = await requestResult<number | undefined>(settings.get(key));
            if (beforePatch) {
                if (revision === undefined) {
                    await requestResult(settings.put(0, key));
                }
                // A sync can observe a reversal before the first PATCH responds. Start
                // tracking these payments without claiming a change if the request fails.
                await Promise.all([...beforePatch].map(async ([orderId, ids]) => {
                    const revisions = await paymentRevisions(settings.transaction, orderId);
                    const size = revisions.size;
                    for (const id of ids) {
                        if (!revisions.has(id)) {
                            revisions.set(id, 0);
                        }
                    }
                    if (revisions.size !== size) {
                        await requestResult(settings.put(revisions, [key, orderId]));
                    }
                }));
            }
            return { revision: revision ?? 0, unsaved, invalidations };
        } catch {
            signal?.throwIfAborted();
            // A failed local read should not prevent a network request. Keep stored payments on ties.
            return { revision: 0, unsaved, invalidations };
        }
    }

    // If local storage is full, other stores in this tab can still recognize the
    // exact token recovered by a committed IndexedDB write.
    private static readonly recoveredPayments = new Map<string, string>();

    private paymentInvalidationKey(id: string) {
        return `${this.database.databaseName}:payment-refresh:${id}`;
    }

    /** Native storage without key enumeration falls back to checking the selected order IDs. */
    async paymentMarkerIds(signal?: AbortSignal) {
        const prefix = this.paymentInvalidationKey('');
        const ids = new Set(this.database.unsavedPayments.keys());
        let keys: string[] | undefined;
        try {
            keys = Storage.keyValue.keysWithPrefix?.(prefix);
        } catch {
            // Access to localStorage itself may be blocked while IndexedDB still works.
            return ids;
        }
        if (!keys) {
            for (const id of await this.getIndexedOrderIds(signal)) {
                ids.add(id);
            }
            return ids;
        }
        for (const key of keys) {
            if (!key.endsWith(':recovered')) {
                ids.add(key.slice(prefix.length).split(':pending:')[0]);
            }
        }
        return ids;
    }

    /** Browsers without Web Locks use one key per failed write. Index those keys once per read. */
    pendingPaymentTokens() {
        return this.paymentMarkerIndex().pendingTokens;
    }

    /** A missing key list requires direct reads. An empty list means no order needs a read. */
    paymentMarkerIndex() {
        const pendingTokens = new Map<string, string[]>();
        const prefix = this.paymentInvalidationKey('');
        let keys: string[] | undefined;
        try {
            keys = Storage.keyValue.keysWithPrefix?.(prefix);
        } catch {
            // Access to localStorage may be denied.
        }
        if (!keys) {
            return { pendingTokens, markerIds: undefined };
        }
        const markerIds = new Set<string>();
        for (const key of keys) {
            if (key.endsWith(':recovered')) {
                continue;
            }
            const [orderKey, token] = key.split(':pending:');
            markerIds.add(orderKey.slice(prefix.length));
            if (token && OrdersStore.recoveredPayments.get(key) !== token) {
                const tokens = pendingTokens.get(orderKey) ?? [];
                tokens.push(token);
                pendingTokens.set(orderKey, tokens);
            }
        }
        return { pendingTokens, markerIds };
    }

    private async recoveredMarker(id: string, transaction?: IDBTransaction) {
        const tx = transaction ?? (await this.database.get()).transaction(WebshopSettingsStore.storeName, 'readonly');
        return requestResult<string | undefined>(tx.objectStore(WebshopSettingsStore.storeName).get(recoveryKey(id)));
    }

    async paymentInvalidation(id: string, pending = this.pendingPaymentTokens(), transaction?: IDBTransaction | 'storage-only', signal?: AbortSignal) {
        try {
            const key = this.paymentInvalidationKey(id);
            let marker = await this.readPaymentMarker(key);
            if (marker && !signal?.aborted && transaction !== 'storage-only' && await this.recoveredMarker(id, transaction).catch(() => undefined) === marker) {
                marker = null;
            }
            const tokens = pending.get(key);
            if (!tokens?.length) {
                return marker;
            }
            // Acknowledgement can succeed even when removing the pending key fails.
            const active = marker ? [marker] : [];
            for (const token of tokens.sort()) {
                if (await Storage.keyValue.getItem(key + ':pending:' + token + ':recovered') !== token) {
                    active.push(token);
                }
            }
            return active.join(',') || null;
        } catch {
            // The caller also checks unsavedPayments for failures in this tab.
            return null;
        }
    }

    private async readPaymentMarker(key: string) {
        const marker = await Storage.keyValue.getItem(key);
        if (marker && OrdersStore.recoveredPayments.get(key) === marker) {
            return null;
        }
        OrdersStore.recoveredPayments.delete(key);
        return marker && await Storage.keyValue.getItem(key + ':recovered') === marker ? null : marker;
    }

    // Serialize read-modify-write across tabs so concurrent failures retain both tokens.
    private async updatePaymentMarker(key: string, update: () => Promise<void>) {
        if (navigator.locks) {
            await navigator.locks.request(key, update);
        } else {
            await update();
        }
    }

    private async acknowledgePaymentMarker(key: string, marker: string, unique: boolean) {
        // The order has committed. Even at quota we can retire the exact published key.
        // Shared keys require the writer lock and another comparison before removal.
        try {
            await Storage.keyValue.setItem(key + ':recovered', marker);
        } catch (error) {
            if (!unique && !navigator.locks) {
                throw error;
            }
            reportCaughtException('browser.dashboard.webshop_orders_repo')(error);
        }
        if (unique || (navigator.locks && await Storage.keyValue.getItem(key) === marker)) {
            await Storage.keyValue.removeItem(key);
            if (unique) {
                await Storage.keyValue.removeItem(key + ':recovered');
            }
        }
    }

    private async clearPaymentInvalidation(id: string, invalidation: string) {
        const key = this.paymentInvalidationKey(id);
        try {
            if (invalidation.includes('write-')) {
                // A writer may publish after a different tab has already confirmed its own token.
                const legacy: string[] = [];
                for (const token of invalidation.split(',')) {
                    if (token.startsWith('write-')) {
                        const pending = key + ':pending:' + token;
                        try {
                            await this.acknowledgePaymentMarker(pending, token, true);
                        } catch (error) {
                            OrdersStore.recoveredPayments.set(pending, token);
                            reportCaughtException('browser.dashboard.webshop_orders_repo')(error);
                        }
                    } else {
                        legacy.push(token);
                    }
                }
                if (!legacy.length) {
                    return;
                }
                invalidation = legacy.join(',');
            }
            await this.updatePaymentMarker(key, async () => {
                if (await this.readPaymentMarker(key) === invalidation) {
                    await this.acknowledgePaymentMarker(key, invalidation, false);
                }
            });
        } catch (error) {
            OrdersStore.recoveredPayments.set(key, invalidation);
            reportCaughtException('browser.dashboard.webshop_orders_repo')(error);
        }
    }

    publishedPaymentToken(id: string) {
        return this.database.unsavedPayments.get(id)?.token;
    }

    localPaymentToken(id: string) {
        return this.database.unsavedPayments.get(id)?.localToken;
    }

    needsPaymentRefresh(id: string) {
        return this.database.unsavedPayments.has(id);
    }

    /** Check acknowledgements before opening the read transaction so it includes the recovered data. */
    async acceptRecoveredPayments(signal?: AbortSignal) {
        for (const id of this.database.unsavedPayments.keys()) {
            signal?.throwIfAborted();
            await this.acceptRecoveredPayment(id, signal);
        }
    }

    // A round advances only after the previous one was acknowledged. Legacy markers are plain UUIDs.
    private recoveryRound(marker: string | null) {
        const last = marker?.split(',').at(-1);
        return last?.includes(':') ? Number(last.split(':')[0]) || 0 : 0;
    }

    async acceptRecoveredPayment(id: string, signal?: AbortSignal) {
        const pending = this.database.unsavedPayments.get(id);
        if (!pending?.token) {
            return false;
        }
        let recovered: string | null;
        try {
            const key = this.paymentInvalidationKey(id);
            const suffix = pending.token.startsWith('write-') ? ':pending:' + pending.token : '';
            const published = key + suffix;
            recovered = OrdersStore.recoveredPayments.get(published) ?? await Storage.keyValue.getItem(published + ':recovered');
            if (!suffix && !recovered?.split(',').includes(pending.token)) {
                if (signal?.aborted) {
                    return false;
                }
                const receipt = await this.recoveredMarker(id);
                if (receipt?.split(',').includes(pending.token)) {
                    recovered = receipt;
                }
            }
            // Only a published token can be retired. A failed publication has no such proof.
            if (!recovered?.split(',').includes(pending.token) && await Storage.keyValue.getItem(published) === null) {
                recovered = pending.token;
            }
        } catch {
            return false;
        }
        const later = this.recoveryRound(recovered) > this.recoveryRound(pending.token);
        if ((!later && !recovered?.split(',').includes(pending.token)) || this.database.unsavedPayments.get(id) !== pending) {
            return false;
        }
        this.database.setUnsavedPayments(id, null);
        return true;
    }

    async invalidatePayments(ids: string[], update: UnsavedPaymentUpdate) {
        await Promise.all(ids.map(async (id) => {
            const localToken = uuidv4();
            const pending: UnsavedPaymentUpdate = { ...update, localToken, token: undefined };
            this.database.setUnsavedPayments(id, pending);
            try {
                const key = this.paymentInvalidationKey(id);
                if (!navigator.locks && Storage.keyValue.keysWithPrefix) {
                    const token = 'write-' + localToken;
                    await Storage.keyValue.setItem(key + ':pending:' + token, token);
                    pending.token = token;
                    return;
                }
                await this.updatePaymentMarker(key, async () => {
                    const previous = await this.readPaymentMarker(key);
                    const round = this.recoveryRound(previous) || this.recoveryRound(await Storage.keyValue.getItem(key + ':recovered')) + 1;
                    const token = round + ':' + localToken;
                    await Storage.keyValue.setItem(key, previous ? previous + ',' + token : token);
                    pending.token = token;
                });
            } catch (error) {
                // Storage may be full. Keep the in-memory marker and let the view refresh.
                reportCaughtException('browser.dashboard.webshop_orders_repo')(error);
            }
        }));
    }

    async updatePayments(ids: string[], payments: Map<string, PrivatePayment>, snapshot: PaymentSnapshot, write?: PaymentWrite) {
        const conflicts = new Set<string>();
        const newerPayments = new Set<string>();
        try {
            return await this.applyStoredUpdate(ids, payments, snapshot, conflicts, newerPayments, write);
        } catch (error) {
            // Retry only the local transaction, reading any concurrent sync again. The PATCH already succeeded.
            reportCaughtException('browser.dashboard.webshop_orders_repo')(error);
            try {
                return await this.applyStoredUpdate(ids, payments, snapshot, conflicts, newerPayments, write);
            } catch (retryError) {
                reportCaughtException('browser.dashboard.webshop_orders_repo')(retryError);
                // A failed transaction must not turn a known reversal back into a confirmed PATCH.
                for (const id of newerPayments) {
                    conflicts.add(id);
                }
                // A failed write in another tab can leave a marker without an IndexedDB revision.
                const pendingTokens = this.pendingPaymentTokens();
                for (const id of ids) {
                    if (this.needsPaymentRefresh(id) || await this.paymentInvalidation(id, pendingTokens, undefined, write?.signal)) {
                        conflicts.add(id);
                    }
                }
                const unverified = ids.filter(id => !conflicts.has(id));
                await this.invalidatePayments(unverified, { baseRevision: snapshot.revision, payments: new Map(payments) });
                if (conflicts.size) {
                    await this.invalidatePayments([...conflicts], { baseRevision: snapshot.revision, payments: new Map() });
                }
                return { changed: [], conflicts, accepted: new Map<string, PrivateOrder>(), registered: new Set(ids) };
            }
        }
    }

    private reconcilePayments(order: PrivateOrder, payments: Map<string, PrivatePayment>, preferOrder: (id: string, unchanged: boolean) => boolean, onAccepted?: (id: string) => void) {
        let changed = false;
        // order.payments omits failed payments, which can also supersede an earlier confirmation.
        for (const item of order.balanceItems) {
            for (const { payment } of item.payments) {
                const confirmed = payments.get(payment.id);
                if (!confirmed) {
                    continue;
                }
                const sameTime = payment.updatedAt.getTime() === confirmed.updatedAt.getTime();
                const unchanged = sameTime && samePayment(payment, confirmed);
                if (payment.updatedAt > confirmed.updatedAt || (sameTime && preferOrder(payment.id, unchanged))) {
                    if (!unchanged) {
                        onAccepted?.(payment.id);
                    }
                    payments.set(payment.id, payment.clone());
                    continue;
                }
                payment.set(confirmed);
                changed = true;
            }
        }
        if (changed) {
            order.updatePricePaid();
        }
        return changed;
    }

    private async applyStoredUpdate(ids: string[], confirmed: Map<string, PrivatePayment>, snapshot: PaymentSnapshot, conflicts: Set<string>, newerPayments: Set<string>, write?: PaymentWrite) {
        // Reconciliation replaces map entries. A retry must start from the original PATCH response.
        const payments = new Map(confirmed);
        if (!write?.connection) {
            write?.signal.throwIfAborted();
        }
        const db = write?.connection ?? await this.database.get();
        const transaction = db.transaction([OrdersStore.storeName, WebshopSettingsStore.storeName], 'readwrite');
        const changed: PrivateOrder[] = [];
        const accepted = new Map<string, PrivateOrder>();
        const syncRevisions = new Map<string, number>();
        const rows = await Promise.all(ids.map(async (id) => {
            const [stored, revisions] = await Promise.all([this.readOrder(id, transaction), paymentRevisions(transaction, id)]);
            if (!stored) {
                // A full sync may have cleared the row while the PATCH was in flight.
                if (!await deletedSince(transaction, id, snapshot)) {
                    conflicts.add(id);
                }
                return;
            }
            // Choose the latest version across all linked orders before applying a shared payment.
            for (const [paymentId, payment] of this.orderPayments(stored.order)) {
                const incoming = confirmed.get(paymentId);
                if (incoming && payment.updatedAt > incoming.updatedAt) {
                    newerPayments.add(id);
                    if (payment.updatedAt > payments.get(paymentId)!.updatedAt) {
                        payments.set(paymentId, payment.clone());
                    }
                }
            }
            return { ...stored, revisions };
        }));
        for (const row of rows) {
            if (!row) {
                continue;
            }
            const { order, syncRevision, revisions } = row;
            const id = order.id;
            const pending = this.database.unsavedPayments.get(id)?.payments;
            // A newer failed write may exist only in memory and be absent from the stored revision.
            for (const [paymentId, unsaved] of pending ?? []) {
                const incoming = confirmed.get(paymentId);
                if (!incoming) {
                    continue;
                }
                const concurrent = snapshot.unsaved.get(id)?.payments.get(paymentId) !== unsaved;
                const sameTime = incoming.updatedAt.getTime() === unsaved.updatedAt.getTime();
                if (incoming.updatedAt < unsaved.updatedAt || (concurrent && sameTime && !samePayment(incoming, unsaved))) {
                    conflicts.add(id);
                    break;
                }
            }
            let alreadyConfirmed = false;
            const preferStored = (paymentId: string, unchanged: boolean) => {
                if (syncRevision <= snapshot.revision && canReplacePayment(snapshot, revisions, id, paymentId, pending?.get(paymentId))) {
                    return false;
                }
                if (unchanged) {
                    // Keep the synced details and still record the PATCH revision.
                    alreadyConfirmed = true;
                } else {
                    conflicts.add(id);
                }
                return true;
            };
            const updated = !conflicts.has(id) && this.reconcilePayments(order, payments, preferStored);
            if (conflicts.has(id)) {
                // One conflicting payment requires verification of the entire order before publishing its balance.
                continue;
            }
            accepted.set(id, order);
            if (alreadyConfirmed && !updated) {
                // A concurrent sync can see the new payment status before the balance item's paid amount changes.
                order.updatePricePaid();
            }
            if (updated || alreadyConfirmed) {
                changed.push(order);
                syncRevisions.set(id, syncRevision);
            }
        }
        includeSharedPaymentOrders(conflicts, snapshot);
        const verified = changed.filter(order => !conflicts.has(order.id));
        if (verified.length) {
            await this.putAll(verified, { paymentTransaction: transaction, payments, syncRevisions });
            // Persist this PATCH, but do not publish a balance that still needs another payment verified.
            for (const order of verified) {
                if (this.needsPaymentRefresh(order.id)) {
                    conflicts.add(order.id);
                }
            }
        }
        for (const [id, payment] of payments) {
            confirmed.set(id, payment);
        }
        return { changed: verified, conflicts, accepted, registered: new Set<string>() };
    }

    async includeStoredPaymentLinks(webshopId: string, candidates: Map<string, Set<string>>, byOrder: Map<string, string[]>, write?: PaymentWrite) {
        if (write?.signal.aborted && !write.connection) {
            return;
        }
        const db = write?.connection ?? await this.database.get();
        const transaction = db.transaction(OrdersStore.storeName, 'readonly');
        await Promise.all([...candidates].map(async ([id, paymentIds]) => {
            // Only inspect the links. The write transaction reconciles payment versions and invalidations.
            const stored = await this.readOrder(id, transaction).catch(reportCaughtException('browser.dashboard.webshop_orders_repo'));
            if (!stored || stored.order.webshopId !== webshopId) {
                return;
            }
            const payments = this.orderPayments(stored.order);
            const linked = new Set(byOrder.get(id));
            for (const paymentId of paymentIds) {
                if (payments.has(paymentId)) {
                    linked.add(paymentId);
                }
            }
            if (linked.size) {
                byOrder.set(id, [...linked]);
            }
        }));
    }

    private orderPayments(order: PrivateOrder) {
        const payments = new Map<string, PrivatePayment>();
        for (const item of order.balanceItems) {
            for (const { payment } of item.payments) {
                payments.set(payment.id, payment);
            }
        }
        return payments;
    }

    /** Compare with the stored order only for overlapping responses or locally tracked payments. */
    private async reconcileStoredPayments(order: PrivateOrder, transaction: IDBTransaction, nextRevision: number, overlap: boolean, pending?: UnsavedPaymentUpdate, snapshot?: PaymentSnapshot) {
        if (snapshot?.verify?.has(order.id) || order.status === OrderStatus.Deleted || (!overlap && !order.balanceItems.some(item => item.payments.length))) {
            return;
        }
        const revisions = await paymentRevisions(transaction, order.id);
        if (!revisions.size && !pending && !overlap) {
            return revisions;
        }
        const current = await this.readOrder(order.id, transaction);
        if (!current && overlap && snapshot && await deletedSince(transaction, order.id, snapshot)) {
            order.status = OrderStatus.Deleted;
            return;
        }

        const stored = current ?? snapshot?.cleared?.get(order.id);
        const latest = stored ? this.orderPayments(stored.order) : new Map<string, PrivatePayment>();
        const synced = snapshot && (stored?.syncRevision ?? 0) > snapshot.revision;
        if (overlap && snapshot?.verify) {
            if (synced && stored && stored.order.updatedAt.getTime() === order.updatedAt.getTime()) {
                // Changes to the time slot, checkout method or payment method can move the group within the same second.
                const encode = (value: PrivateOrder) => JSON.stringify(value.data.encode({ version: Version, medium: EncodeMedium.Database }));
                if (stored.order.status !== order.status || encode(stored.order) !== encode(order)) {
                    snapshot.verify.set(order.id, snapshot.invalidations.get(order.id) ?? null);
                    return;
                }
            }
            // The response can predate either an added payment or a removed refund.
            const incoming = this.orderPayments(order);
            for (const id of new Set([...latest.keys(), ...incoming.keys()])) {
                if (!synced && (revisions.get(id) ?? 0) <= snapshot.revision) {
                    continue;
                }
                const payment = incoming.get(id);
                const other = latest.get(id);
                if (!payment || !other || (payment.updatedAt.getTime() === other.updatedAt.getTime() && !samePayment(payment, other))) {
                    snapshot.verify.set(order.id, snapshot.invalidations.get(order.id) ?? null);
                    return;
                }
            }
        }
        if (pending) {
            // Another tab may already have recovered this failed write from the server.
            for (const id of this.orderPayments(order).keys()) {
                const unsaved = pending.payments.get(id);
                if (!unsaved) {
                    continue;
                }
                const other = latest.get(id);
                const newerRevision = (revisions.get(id) ?? 0) > pending.baseRevision;
                if (!other || unsaved.updatedAt > other.updatedAt || (!newerRevision && unsaved.updatedAt.getTime() === other.updatedAt.getTime())) {
                    latest.set(id, unsaved);
                }
            }
        }
        // An older sync still in flight must not undo a same-second reversal. Only advance
        // the changed payment, so overlapping syncs can still update other payments.
        let changed = false;
        this.reconcilePayments(order, latest, id => !synced && canReplacePayment(snapshot, revisions, order.id, id, pending?.payments.get(id)), (id) => {
            if (snapshot && revisions.has(id)) {
                revisions.set(id, nextRevision);
                changed = true;
            }
        });
        if (synced && stored && stored.order.updatedAt > order.updatedAt) {
            // Order and payment versions advance independently. Keep the newer order
            // and apply any newer payments from the response.
            order.set(stored.order);
            this.reconcilePayments(order, latest, (_id, unchanged) => unchanged);
        }
        if (changed) {
            transaction.objectStore(WebshopSettingsStore.storeName).put(revisions, [WebshopSettingsKeys.OrdersPaymentRevision, order.id]);
        }
        return revisions;
    }

    async putAll(orders: PrivateOrder[], { paymentTransaction, payments, syncRevisions, snapshot, syncState, connection }: {
        connection?: IDBDatabase | null;
        syncState?: SyncState;
        paymentTransaction?: IDBTransaction;
        payments?: Map<string, PrivatePayment>;
        syncRevisions?: Map<string, number>;
        snapshot?: PaymentSnapshot;
    } = {}) {
        const transaction = paymentTransaction ?? (connection ?? await this.database.get()).transaction([OrdersStore.storeName, WebshopSettingsStore.storeName], 'readwrite');
        const settings = transaction.objectStore(WebshopSettingsStore.storeName);
        const key = WebshopSettingsKeys.OrdersPaymentRevision;
        const [revision, detailsVersion] = await Promise.all([
            requestResult<number | undefined>(settings.get(key)),
            this.filterDetailsVersion(settings),
        ]);
        if (!detailsVersion.current) {
            settings.delete(detailRange());
        }
        const nextRevision = (revision ?? 0) + 1;
        const overlap = !!snapshot && snapshot.revision < (revision ?? 0);
        const unsaved = this.pendingPayments(orders.map(order => order.id));
        const reconciled = new Map<string, Map<string, number>>();
        const verify = snapshot?.verify;
        if (!paymentTransaction && orders.length) {
            let candidates = orders;
            if (!overlap && revision === undefined) {
                candidates = orders.filter(order => unsaved.has(order.id));
            } else if (!overlap && orders.length > 1 && unsaved.size !== orders.length) {
                const range = IDBKeyRange.bound([key], [key, []]);
                let tracked = snapshot?.trackedOrders;
                // Starting a PATCH can add tracking keys without advancing the revision.
                // Keys are retained even after deleting an order or clearing the order store.
                if (!tracked || await requestResult(settings.count(range)) !== tracked.size) {
                    const keys = await requestResult<[string, string][]>(settings.getAllKeys(range));
                    tracked = new Set(keys.map(([, id]) => id));
                    if (snapshot) {
                        snapshot.trackedOrders = tracked;
                    }
                }
                candidates = orders.filter(order => unsaved.has(order.id) || tracked.has(order.id));
            }
            if (candidates.length) {
                await Promise.all(candidates.map(async (order) => {
                    const revisions = await this.reconcileStoredPayments(order, transaction, nextRevision, overlap, unsaved.get(order.id), snapshot);
                    if (revisions && (unsaved.has(order.id) || snapshot?.invalidations.has(order.id))) {
                        reconciled.set(order.id, revisions);
                    }
                }));
            }
        }
        if (verify?.size) {
            // A withheld order may be missing. Closing during verification must leave this cache incomplete.
            syncState?.setIncomplete(settings);
            orders = orders.filter(order => !verify.has(order.id));
        }
        // A later failure may not have been able to publish its own token at quota.
        const canAcknowledge = (id: string) => {
            const current = this.database.unsavedPayments.get(id);
            return !current || current === snapshot?.unsaved.get(id);
        };
        const recoveredFromMarker = (id: string) => snapshot?.invalidations.has(id) && !unsaved.get(id)?.payments.size;
        const confirmed = paymentTransaction ? orders : orders.filter(order => unsaved.has(order.id) || snapshot?.invalidations.has(order.id));
        if (confirmed.length) {
            await Promise.all(confirmed.map(async (order) => {
                const revisions = reconciled.get(order.id) ?? await paymentRevisions(transaction, order.id);
                const updates = payments ?? unsaved.get(order.id)?.payments;
                // Another tab only knows the order marker. Protect the freshly fetched
                // payments against responses that were already in flight before recovery.
                const recovered = recoveredFromMarker(order.id);
                for (const item of order.balanceItems) {
                    for (const { payment } of item.payments) {
                        if (recovered || updates?.has(payment.id)) {
                            revisions.set(payment.id, nextRevision);
                        }
                    }
                }
                settings.put(revisions, [key, order.id]);
                // Without a lock we cannot remove a shared marker safely. Commit the exact
                // acknowledgement with the order in case localStorage is already full.
                const marker = snapshot?.invalidations.get(order.id);
                if (!navigator.locks && marker && canAcknowledge(order.id)) {
                    const shared = marker.split(',').filter(token => !token.startsWith('write-')).join(',');
                    if (shared) {
                        settings.put(shared, recoveryKey(order.id));
                    }
                }
            }));
        }
        if (confirmed.length || snapshot || orders.some(order => order.status === OrderStatus.Deleted)) {
            settings.put(nextRevision, key);
        }
        await new Promise<void>((resolve, reject) => {
            this.replaceChangeToken(transaction, () => {
                for (const order of orders) {
                    this.updateIndexValues(order);
                }
            });

            transaction.oncomplete = () => {
                // Consecutive pages of this sync do not overlap each other.
                if (snapshot && !overlap) {
                    snapshot.revision = nextRevision;
                }
                for (const order of confirmed) {
                    const pending = unsaved.get(order.id);
                    // An empty update records a failed verification. There is no payment
                    // to reconcile, so only a request started after that failure can clear it.
                    if (pending && (!paymentTransaction || [...pending.payments.keys()].every(id => payments?.has(id)))
                        && (!snapshot?.invalidations.has(order.id) || canAcknowledge(order.id))
                        && (pending.payments.size || snapshot?.unsaved.get(order.id) === pending)
                        && pending === this.database.unsavedPayments.get(order.id)) {
                        this.database.setUnsavedPayments(order.id, null);
                    }
                }
                resolve();
            };

            transaction.onabort = () => reject(transaction.error);
            transaction.onerror = (event) => {
                // Reconnect on the next use. Deleting the database would lose orders that the sync cursor counts as stored.
                this.database.close();
                reject(event);
            };

            // Do the actual saving
            const objectStore = transaction.objectStore(OrdersStore.storeName);

            for (const order of orders) {
                if (order.status === OrderStatus.Deleted) {
                    settings.put(nextRevision, deletionKey(order.id));
                    settings.delete([WebshopSettingsKeys.OrderFilterDetails, order.id]);
                    objectStore.delete(order.id);
                } else {
                    const indexBox = createPrivateOrderIndexBox(order);
                    const record = indexBox.encode({ version: Version, medium: EncodeMedium.Database });
                    // A payment-only write must preserve observations of the other payments.
                    const syncRevision = snapshot ? nextRevision : syncRevisions?.get(order.id);
                    settings.put(orderFilterDetails(order), [WebshopSettingsKeys.OrderFilterDetails, order.id]);
                    objectStore.put(syncRevision ? { ...record, syncRevision } : record);
                }
            }
        });

        // Clear only the marker seen before this request, and only after IndexedDB committed.
        for (const order of confirmed) {
            const marker = snapshot?.invalidations.get(order.id);
            if (marker && canAcknowledge(order.id)) {
                await this.clearPaymentInvalidation(order.id, marker);
            }
        }
    }

    async streamRaw<T>({ callback, filter, limit, sortItem, after, ids, idOffset, transform, openTransaction, signal }: {
        transform: (rawOrder: any) => Promise<T>;
        /**
         * Called for every order that matches, before the cursor moves on. Anything it awaits has to
         * keep the transaction alive, so it may only await work on `openTransaction`.
         */
        callback: (data: T) => void | Promise<void>;
        filter?: StamhoofdFilter;
        limit?: number;
        sortItem?: SortItem & { key: OrderIndexedDBIndex | 'id' };
        /**
         * Only visit the orders the cursor of the sortItem visits after the order with this key ([index value, id], or the id
         * when sorting on id).
         */
        after?: IDBValidKey | null;
        /**
         * Only visit these orders, in this order. Cannot be combined with a sortItem or after.
         */
        ids?: string[];
        idOffset?: number;
        openTransaction?: IDBTransaction;
        /**
         * Stops the stream and rejects with the abort reason. Checked before every cursor step.
         */
        signal?: AbortSignal;
    },
    ): Promise<number> {
        signal?.throwIfAborted();

        const transaction = openTransaction ?? (await this.database.get()).transaction([OrdersStore.storeName, WebshopSettingsStore.storeName], 'readonly');

        return await new Promise<number>((resolve, reject) => {
            transaction.onerror = (event) => {
                // Reconnect on the next use. Deleting the database would lose orders that the sync cursor counts as stored.
                this.database.close();
                reject(event);
            };

            const objectStore = transaction.objectStore(OrdersStore.storeName);

            let matchedItemsCount = 0;
            let totalIterationCount = 0;
            let lastId: string | undefined;

            let compiledFilter: InMemoryFilterRunner | undefined;

            try {
                if (filter) {
                    compiledFilter = compileOrderFilter(filter);
                }
            } catch (e: any) {
                console.error('Compile filter failed', e);
                reject(new CompilerFilterError((e.message as string | undefined) ?? 'Compile filter failed'));
                return;
            }

            /**
             * Returns true if the stream should stop.
             */
            const shouldStop = (): boolean => {
                if (signal?.aborted) {
                    // Not continuing the cursor lets the transaction complete normally
                    reject(signal.reason);
                    return true;
                }

                if (limit && matchedItemsCount >= limit) {
                    resolve(totalIterationCount);
                    return true;
                }
                return false;
            };

            const markers = this.paymentMarkerIndex();
            const handleValue = (value: unknown, next: () => void) => {
                if (!isStoredOrder(value)) {
                    reject(new Error('Invalid stored order'));
                    return;
                }
                this.assertPaymentCurrent(value.value.id, markers, transaction, signal).then(() => transform(value)).then(async (decodedResult) => {
                    lastId = value.value.id;
                    if (compiledFilter && !compiledFilter(decodedResult)) {
                        totalIterationCount += 1;
                        next();
                        return;
                    }

                    try {
                        await callback(decodedResult);
                    } catch (e: any) {
                        console.error('callback failed', e);
                        // Propagate error
                        reject(new CallbackError((e.message as string | undefined) ?? 'Callback failed'));
                        return;
                    }

                    totalIterationCount += 1;
                    matchedItemsCount += 1;
                    next();
                }).catch((e) => {
                    if (e instanceof StalePaymentError) {
                        e.visited = totalIterationCount;
                        e.delivered = matchedItemsCount;
                        e.lastId = lastId;
                    }
                    reject(e);
                });
            };

            if (ids) {
                if (sortItem || after) {
                    reject(new Error('ids cannot be combined with a sortItem or after'));
                    return;
                }
                let position = idOffset ?? 0;

                const getNext = () => {
                    if (shouldStop()) {
                        return;
                    }
                    if (position >= ids.length) {
                        resolve(totalIterationCount);
                        return;
                    }
                    const getRequest = objectStore.get(ids[position]);
                    position += 1;
                    getRequest.onsuccess = () => {
                        if (getRequest.result === undefined) {
                            totalIterationCount += 1;
                            getNext();
                            return;
                        }
                        handleValue(getRequest.result, getNext);
                    };
                };
                getNext();
                return;
            }

            let request: IDBRequest<IDBCursorWithValue | null>;
            const isAscending = sortItem?.order !== SortItemDirection.DESC;

            // Index value and id of the order to continue after, when sorting on an index
            let afterInIndex: { value: IDBValidKey; id: IDBValidKey } | null = null;

            try {
                if (sortItem && after !== null && after !== undefined && sortItem.key !== 'id') {
                    afterInIndex = { value: (after as IDBValidKey[])[0], id: (after as IDBValidKey[])[1] };
                }

                const direction: IDBCursorDirection = isAscending ? 'next' : 'prev';
                if (!sortItem || sortItem.key === 'id') {
                    const range = (after === null || after === undefined) ? null : (isAscending ? IDBKeyRange.lowerBound(after, true) : IDBKeyRange.upperBound(after, true));
                    request = objectStore.openCursor(range, direction);
                } else {
                    // Starts at the first order with the same index value: the ones up to the id are skipped below
                    const range = afterInIndex ? (isAscending ? IDBKeyRange.lowerBound(afterInIndex.value) : IDBKeyRange.upperBound(afterInIndex.value)) : null;
                    request = objectStore.index(sortItem.key).openCursor(range, direction);
                }
            } catch (e) {
                reject(e);
                return;
            }

            /**
             * Moves the cursor past the orders with the index value of afterInIndex, up to and including its id.
             * Returns false once the cursor is after it.
             */
            const skipUpToAfter = (cursor: IDBCursorWithValue): boolean => {
                if (!afterInIndex || indexedDB.cmp(cursor.key, afterInIndex.value) !== 0) {
                    afterInIndex = null;
                    return false;
                }
                const position = indexedDB.cmp(cursor.primaryKey, afterInIndex.id) * (isAscending ? 1 : -1);
                if (position > 0) {
                    afterInIndex = null;
                    return false;
                }
                if (position === 0) {
                    cursor.continue();
                } else {
                    cursor.continuePrimaryKey(afterInIndex.value, afterInIndex.id);
                }
                return true;
            };

            const onsuccess = () => {
                if (shouldStop()) {
                    return;
                }

                const cursor = request.result;
                if (!cursor) {
                    // no more results
                    resolve(totalIterationCount);
                    return;
                }

                if (skipUpToAfter(cursor)) {
                    return;
                }

                handleValue(cursor.value, () => cursor.continue());
            };

            request.onsuccess = onsuccess;
        });
    }

    async getAllRaw(stalePayments?: Set<string>, signal?: AbortSignal): Promise<any []> {
        await this.acceptRecoveredPayments(signal);
        signal?.throwIfAborted();
        const db = await this.database.get();
        signal?.throwIfAborted();

        const orders = await new Promise<StoredOrder[]>((resolve, reject) => {
            const transaction = db.transaction([OrdersStore.storeName], 'readonly');

            transaction.onerror = (event) => {
                // Reconnect on the next use. Deleting the database would lose orders that the sync cursor counts as stored.
                this.database.close();
                reject(event);
            };

            const objectStore = transaction.objectStore(OrdersStore.storeName);

            const request: IDBRequest<StoredOrder[]> = objectStore.getAll();

            request.onsuccess = () => resolve(request.result);
        });
        const markers = this.paymentMarkerIndex();
        const current: StoredOrder[] = [];
        for (const order of orders) {
            try {
                signal?.throwIfAborted();
                await this.assertPaymentCurrent(order.value.id, markers, undefined, signal);
                current.push(order);
            } catch (error) {
                if (!stalePayments || !(error instanceof StalePaymentError)) {
                    throw error;
                }
                stalePayments.add(order.value.id);
            }
        }
        return current;
    }

    async clear(snapshot?: PaymentSnapshot, state?: SyncState): Promise<void> {
        const db = await this.database.get();
        const transaction = db.transaction([OrdersStore.storeName, WebshopSettingsStore.storeName], 'readwrite');
        if (snapshot) {
            // A full sync clears the orders before writing its first page. Keep only the payments
            // needed to reconcile its pages, including PATCHes completed while that page was in flight.
            const key = WebshopSettingsKeys.OrdersPaymentRevision;
            const settings = transaction.objectStore(WebshopSettingsStore.storeName);
            const keys = await requestResult<[string, string][]>(settings.getAllKeys(IDBKeyRange.bound([key], [key, []])));
            snapshot.trackedOrders = new Set(keys.map(([, id]) => id));
            const revision = await requestResult<number | undefined>(settings.get(key));
            const cleared: NonNullable<PaymentSnapshot['cleared']> = new Map();
            if ((revision ?? 0) > snapshot.revision) {
                // Remote-only writes have no payment keys. Inspect revisions in bounded batches
                // only on overlap, decoding just the orders we need after the clear.
                const tracked = new Set(keys.map(([, id]) => id));
                const orders = transaction.objectStore(OrdersStore.storeName);
                const batchSize = 100;
                let range: IDBKeyRange | undefined;
                while (true) {
                    const batch = await requestResult<StoredOrder[]>(orders.getAll(range, batchSize));
                    for (const record of batch) {
                        if (tracked.has(record.value.id) || (typeof record.syncRevision === 'number' && record.syncRevision > snapshot.revision)) {
                            const { order, syncRevision } = this.decodeStoredOrder(record);
                            cleared.set(order.id, { syncRevision, order });
                        }
                    }
                    if (batch.length < batchSize) {
                        break;
                    }
                    range = IDBKeyRange.lowerBound(batch[batch.length - 1].value.id, true);
                }
            } else {
                await Promise.all(keys.map(async ([, id]) => {
                    const stored = await this.readOrder(id, transaction);
                    if (stored) {
                        cleared.set(id, stored);
                    }
                }));
            }
            snapshot.cleared = cleared;
        }

        return new Promise<void>((resolve, reject) => {
            transaction.onabort = () => reject(transaction.error);
            state?.clearInTransaction(transaction.objectStore(WebshopSettingsStore.storeName));
            transaction.oncomplete = () => resolve();
            transaction.objectStore(WebshopSettingsStore.storeName).delete(detailRange());
            transaction.objectStore(OrdersStore.storeName).clear();
            this.replaceChangeToken(transaction, () => {
                for (const values of this.indexValues.values()) {
                    values.clear();
                }
            });
        });
    }

    async countAll() {
        return await this.database.countStore(OrdersStore.storeName);
    }
}

/**
 * Responsible for webshop orders network operations.
 */
class WebshopOrdersApiClient {
    private _isFetching = false;
    readonly state: SyncState;

    private readonly webshopId: string;
    private readonly context: SessionContext;
    private readonly settingsStore: WebshopSettingsStore;

    get hasFetchedOne() {
        return this.state.syncCursor !== null;
    }

    get isFetching() {
        return this._isFetching;
    }

    constructor({ context, settingsStore, webshopId }: { context: SessionContext; settingsStore: WebshopSettingsStore; webshopId: string }, private readonly read: typeof withSyncRequest) {
        this.context = context;
        this.settingsStore = settingsStore;
        this.webshopId = webshopId;
        this.state = new SyncState(settingsStore, { cursor: 'lastFetchedOrder', completed: 'ordersSyncCompleted', lastSyncedAt: 'ordersLastSyncedAt' });
    }

    reset() {
        this._isFetching = false;
        this.state.reset();
    }

    /**
     * Get the orders from the backend and store them in  the indexed db
     * @param isFetchAll true if all orders should be fetched (and not only the updated orders)
     * @returns true if the backend returned updated orders
     */
    async getAllUpdated({ isFetchAll, onResultsReceived, onProgress, signal }: { signal?: AbortSignal; isFetchAll?: boolean; onResultsReceived: (results: PrivateOrder[]) => Promise<void> | void; onProgress?: (progress: SyncProgress) => void }): Promise<void> {
        if (this._isFetching) {
            return;
        }

        signal?.throwIfAborted();
        this._isFetching = true;

        try {
            await this.state.load(signal);
            await this.download({ isFetchAll, onResultsReceived, onProgress, signal });
        } finally {
            this._isFetching = false;
        }
    }

    private async download({ isFetchAll, onResultsReceived, onProgress, signal }: Parameters<WebshopOrdersApiClient['getAllUpdated']>[0]) {
        // create request
        const filter: StamhoofdFilter = {
            webshopId: this.webshopId,
        };

        const cursor = isFetchAll ? null : this.state.syncCursor;
        if (cursor) {
            filter['updatedAt'] = { $gt: cursor.updatedAt };
        }

        // The cursor can start one second early (see SyncState.setCursor), so the sync can start with items that are already stored
        const newItemsFilter = getNewItemsFilter(this.webshopId, cursor ? (cursor.itemUpdatedAt ?? cursor.updatedAt) : null);

        const request = new LimitedFilteredRequest({
            limit: 100,
            filter,
        });

        // fetch
        const fetcher: ObjectFetcher<PrivateOrder> = {
            extendSort(): SortList {
                // fetchAll does clear list anyway, no need to assert
                return [
                    { key: 'updatedAt', order: SortItemDirection.ASC },
                    { key: 'number', order: SortItemDirection.ASC },
                    { key: 'id', order: SortItemDirection.ASC },
                ];
            },
            fetch: async (data: LimitedFilteredRequest) => {
                const response = await this.read(signal, bag => this.context.authenticatedServer.request({
                    method: 'GET',
                    path: '/webshop/orders',
                    decoder: new PaginatedResponseDecoder(new ArrayDecoder(PrivateOrder as Decoder<PrivateOrder>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
                    query: data,
                    shouldRetry: false,
                    owner: this,
                    bag,
                }));
                return response.data;
            },
            fetchCount: async (data: CountFilteredRequest): Promise<number> => {
                const response = await this.read(signal, bag => this.context.authenticatedServer.request({
                    method: 'GET',
                    path: '/webshop/orders/count',
                    decoder: CountResponse as Decoder<CountResponse>,
                    query: data,
                    shouldRetry: false,
                    owner: this,
                    bag,
                }));
                return response.data.count;
            },
        };

        await fetchAll(request, fetcher, {
            onResultsReceived,
            ...(onProgress
                ? {
                        countAfterFirstPage: async () => countSyncItems(fetcher, filter, newItemsFilter, signal),
                        onProgress: (count: number, total: number) => onProgress({ count, total }),
                    }
                : {}),
        });
    }

    async getById(id: string, signal?: AbortSignal): Promise<PrivateOrder | undefined> {
        return (await this.getByIds([id], signal))[0];
    }

    async getByIds(ids: string[], signal?: AbortSignal): Promise<PrivateOrder[]> {
        const response = await this.read(signal, bag => this.context.authenticatedServer.request({
            method: 'GET',
            path: '/webshop/orders',
            decoder: new PaginatedResponseDecoder(new ArrayDecoder(PrivateOrder as Decoder<PrivateOrder>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
            query: new LimitedFilteredRequest({
                filter: { webshopId: this.webshopId, id: ids.length === 1 ? ids[0] : { $in: ids } },
                limit: ids.length,
            }),
            shouldRetry: false,
            timeout: SINGLE_FETCH_TIMEOUT_MS,
            owner: this,
            bag,
        }));
        return response.data.results;
    }

    async putPatches(patches: PatchableArrayAutoEncoder<PrivateOrder>) {
        const response = await this.context.authenticatedServer.request({
            method: 'PATCH',
            path: '/webshop/' + this.webshopId + '/orders',
            decoder: new ArrayDecoder(PrivateOrder as Decoder<PrivateOrder>),
            body: patches,
            shouldRetry: false,
            owner: this,
        });

        return response.data;
    }

    async clearLastFetchedOrder() {
        await this.state.clear();
    }
}
