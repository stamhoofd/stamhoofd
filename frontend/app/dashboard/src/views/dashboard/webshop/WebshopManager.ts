import { logs } from '@opentelemetry/api';
import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, EncodeMedium, ObjectData } from '@stamhoofd/common-encoding';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { EventBus } from '@stamhoofd/frontend-application/EventBus';
import { OrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { SortItem, StamhoofdFilter, WebshopPreview } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { LimitedFilteredRequest, PaginatedResponseDecoder, PrivateOrderWithTickets, PrivateWebshop, Version, WebshopWithOrganization } from '@stamhoofd/structures';
import { IndexBoxDecoder } from './IndexBox';
import { filterNeedsTickets } from './orderTicketFilters';
import type { OrderIndexedDBIndex } from './ordersIndexedDBSorters';
import { WebshopDatabase } from './repositories/WebshopDatabase';
import { OrdersStore, StalePaymentError, WebshopOrdersRepo } from './repositories/WebshopOrdersRepo';
import { WebshopSettingsStore } from './repositories/WebshopSettingsStore';
import { WebshopTicketPatchesStore, WebshopTicketsRepo, WebshopTicketsStore } from './repositories/WebshopTicketsRepo';
import type { SyncProgress } from './repositories/syncProgress';
import { isSyncAccessDenied, isSyncCancelled, syncFailureKind, waitForSync, withSyncRequest } from './repositories/syncProgress';

const logger = logs.getLogger('@stamhoofd/dashboard');

export type SyncPart = { isRunning: boolean; progress: SyncProgress | null };

type OrderStreamOptions = {
    callback: (data: PrivateOrderWithTickets, db: IDBDatabase) => void;
    filter?: StamhoofdFilter;
    withTickets?: boolean;
    limit?: number;
    sortItem?: SortItem & { key: OrderIndexedDBIndex | 'id' };
    after?: IDBValidKey | null;
    ids?: string[];
    idOffset?: number;
    signal?: AbortSignal;
};

/**
 * Responsible for managing a single webshop orders and tickets
 * + persistent storage and loading orders from local database instead of the server
 */
export class WebshopManager {
    preview: WebshopPreview;
    webshop: PrivateWebshop | null = null;
    lastFetchedWebshop: Date | null = null;

    private readonly webshopStoreName = 'webshop';

    private webshopPromise: Promise<PrivateWebshop> | null = null;
    private webshopFetchPromise: Promise<PrivateWebshop> | null = null;

    private readonly context: SessionContext;
    private readonly webshopApiClient: WebshopApiClient;
    private static readonly orderDenials = new EventBus<string, void>();
    private static denialChannel?: BroadcastChannel | null;
    // A full disk can prevent recording a denial. Share the fallback across managers
    // of this webshop until a fresh check succeeds for the same user.
    private static readonly unsavedDenials = new Map<string, string>();
    private readonly orderAccessKey: `orderAccessDenied:${string}` | undefined;
    readonly database: WebshopDatabase;

    // repos
    readonly settings: WebshopSettingsStore;
    readonly tickets: WebshopTicketsRepo;
    readonly orders: WebshopOrdersRepo;

    /**
     * State of the running syncAll, null if none is running.
     * Finished parts keep their progress so the combined progress never goes back.
     */
    syncState: { tickets: SyncPart; orders: SyncPart } | null = null;
    private syncPromise: Promise<void> | null = null;
    // A table and other consumers share the download until the webshop itself closes.
    private syncController = new AbortController();

    /** Shared downloads stay active until the webshop itself closes. */
    get syncSignal() {
        return this.syncController.signal;
    }

    get hasWrite() {
        return this.context.auth.canAccessWebshop(this.preview, PermissionLevel.Write);
    }

    get hasRead() {
        return this.context.auth.canAccessWebshop(this.preview, PermissionLevel.Read);
    }

    constructor(context: SessionContext, preview: WebshopPreview) {
        this.context = context;
        this.preview = preview;
        this.orderAccessKey = context.user ? `orderAccessDenied:${context.user.id}` : undefined;

        if (this.orderAccessKey && WebshopManager.denialChannel === undefined) {
            WebshopManager.denialChannel = WebshopManager.openDenialChannel();
        }

        const webshopId = preview.id;
        const database = new WebshopDatabase({ webshopId, userId: context.user?.id });
        this.database = database;

        const settingsStore = new WebshopSettingsStore(database);
        this.settings = settingsStore;
        this.webshopApiClient = new WebshopApiClient({ context, webshopId });
        // Direct reads by the scanner and payment recovery can run outside syncAll.
        const read: typeof withSyncRequest = (signal, request) => this.trackOrderAccess(withSyncRequest(signal, request), this.syncSignal);
        const trackOrderAccess = this.trackOrderAccess.bind(this);
        this.tickets = new WebshopTicketsRepo({
            database, context, settingsStore, webshopId,
            getSyncSignal: () => this.syncSignal,
            assertAccess: signal => this.assertCachedOrderAccess(signal),
            trackOrderAccess,
        }, read);
        this.orders = new WebshopOrdersRepo({
            database, context, settingsStore, webshopId,
            tickets: this.tickets,
            getSyncSignal: () => this.syncSignal,
            trackOrderAccess,
        }, read);
    }

    /**
     * Download all updated tickets and orders, or join the running download.
     */
    syncAll({ verifyOrderAccess = false, onStoredDenial }: { verifyOrderAccess?: boolean; onStoredDenial?: () => Promise<void> } = {}): Promise<void> {
        return verifyOrderAccess ? this.checkOrderAccess({ onStoredDenial, sync: true }) : this.downloadUpdates();
    }

    orderAccessError() {
        return new SimpleError({
            code: 'permission_denied',
            statusCode: 403,
            message: 'Cannot read orders for this webshop',
            human: $t('%aHm'),
        });
    }

    /** Order and ticket queries silently filter out webshops the user can no longer read. */
    async verifyOrderAccess() {
        if (!this.orderAccessKey || !await this.webshopApiClient.canRead(this.syncSignal)) {
            throw this.orderAccessError();
        }
    }

    private get denialKey() {
        return this.database.databaseName + ':' + this.orderAccessKey;
    }

    // A standalone scanner has no order view listening for changes. Keep one
    // receiver per tab, independent of mounted views and without retaining managers.
    private static openDenialChannel() {
        try {
            if (typeof BroadcastChannel === 'undefined') {
                return null;
            }
            const channel = new BroadcastChannel('webshop-order-access');
            channel.onmessage = ({ data }: MessageEvent<{ key: string; token: string }>) => {
                if (typeof data?.key === 'string' && typeof data.token === 'string') {
                    WebshopManager.unsavedDenials.set(data.key, data.token);
                    WebshopManager.notifyDenial(data.key);
                }
            };
            return channel;
        } catch (error) {
            // Storage restrictions must not prevent local notification or persistence.
            void reportException({ error, boundary: 'browser.dashboard.webshop_order_access', logger });
            return null;
        }
    }

    private static notifyDenial(key: string) {
        void WebshopManager.orderDenials.sendEvent(key, undefined).catch(error => reportException({ error, boundary: 'browser.dashboard.webshop_order_access', logger }));
    }

    /** Open views must clear their data even if they never receive another update. */
    onOrderAccessDenied(listener: () => void) {
        WebshopManager.orderDenials.addListener(listener, this.denialKey, listener);
        return () => WebshopManager.orderDenials.removeListener(listener);
    }

    private readonly recordedDenials = new WeakSet<object>();

    async rememberOrderDenial(signal: AbortSignal, error?: object, connection?: IDBDatabase | null) {
        // A submitted write can still report revoked access after the view closes.
        // Never reopen the database to persist its response.
        if (connection === undefined) {
            signal.throwIfAborted();
        }
        // A failed request can also reach the shared sync and its caller.
        if (error) {
            if (this.recordedDenials.has(error)) {
                return;
            }
            this.recordedDenials.add(error);
        }
        WebshopManager.notifyDenial(this.denialKey);
        if (this.orderAccessKey) {
            const token = crypto.randomUUID();
            WebshopManager.unsavedDenials.set(this.denialKey, token);
            WebshopManager.denialChannel?.postMessage({ key: this.denialKey, token });
            try {
                if (connection === null) {
                    return;
                }
                await this.settings.set(this.orderAccessKey, token, connection);
                if (WebshopManager.unsavedDenials.get(this.denialKey) === token) {
                    WebshopManager.unsavedDenials.delete(this.denialKey);
                }
            } catch (error) {
                void reportException({ error, boundary: 'browser.dashboard.webshop_order_access', logger });
            } finally {
                // A listener can have closed this webshop, and storing the denial then opened the database again
                if (connection === undefined && signal.aborted) {
                    this.database.close();
                }
            }
        }
    }

    private assertSameUser() {
        if (this.database.userId !== this.context.user?.id) {
            throw this.orderAccessError();
        }
    }

    private assertKnownOrderAccess() {
        this.assertSameUser();
        if (!this.hasRead || WebshopManager.unsavedDenials.has(this.denialKey)) {
            throw this.orderAccessError();
        }
    }

    async assertCachedOrderAccess(signal: AbortSignal) {
        signal.throwIfAborted();
        // Also before reading the storage: a storage error must not hide that the access is gone.
        this.assertKnownOrderAccess();
        const stored = this.orderAccessKey && await this.settings.get<string | boolean>(this.orderAccessKey);
        this.assertKnownOrderAccess();
        if (stored) {
            throw this.orderAccessError();
        }
        signal.throwIfAborted();
    }

    // Record a refusal as soon as its request finishes. Other downloads may still be
    // running when the user closes this webshop.
    private async trackOrderAccess<T>(request: Promise<T>, signal: AbortSignal, connection?: IDBDatabase | null) {
        try {
            return await request;
        } catch (error) {
            if (isSyncAccessDenied(error) && (!signal.aborted || connection !== undefined)) {
                await this.rememberOrderDenial(signal, error, connection);
            }
            throw error;
        }
    }

    /** A cached denial remains binding until the server confirms access to this specific webshop. */
    async checkOrderAccess({ sync = false, onStoredDenial }: { sync?: boolean; onStoredDenial?: () => Promise<void> } = {}) {
        const signal = this.syncSignal;
        const key = this.orderAccessKey;
        const unsaved = WebshopManager.unsavedDenials.get(this.denialKey);
        const stored = key && await this.settings.get<string | boolean>(key);
        const denied = stored || unsaved;
        signal.throwIfAborted();
        if (denied && onStoredDenial) {
            // Clear previously displayed rows before waiting on a potentially slow connection.
            await onStoredDenial();
            signal.throwIfAborted();
        }
        this.assertSameUser();
        try {
            const access = this.trackOrderAccess(this.verifyOrderAccess(), signal);
            if (sync) {
                await waitForSync(access, this.downloadUpdates());
            } else {
                await access;
            }
        } catch (error) {
            signal.throwIfAborted();
            if (isSyncAccessDenied(error)) {
                throw error;
            }
            if (denied) {
                throw this.orderAccessError();
            }
            // The table handles transient failures itself to show its retry state.
            if (sync || isSyncCancelled(signal, error) || syncFailureKind(error) === 'permanent') {
                throw error;
            }
            return this.assertCachedOrderAccess(signal);
        }
        signal.throwIfAborted();
        this.assertSameUser();
        if (key && stored) {
            if (!await this.settings.clearDenialIfUnchanged(key, stored)) {
                throw this.orderAccessError();
            }
            signal.throwIfAborted();
        }
        if (unsaved && WebshopManager.unsavedDenials.get(this.denialKey) === unsaved) {
            WebshopManager.unsavedDenials.delete(this.denialKey);
        }
        await this.assertCachedOrderAccess(signal);
    }

    private downloadUpdates(): Promise<void> {
        if (this.syncPromise) {
            return this.syncPromise;
        }

        this.syncState = {
            tickets: { isRunning: true, progress: null },
            orders: { isRunning: true, progress: null },
        };
        const sync = this.syncState;
        const { signal } = this.syncController;

        const run = async (part: SyncPart, fetch: (onProgress: (progress: SyncProgress | null) => void) => Promise<void>) => {
            try {
                await this.trackOrderAccess(fetch((progress) => {
                    part.progress = progress;
                }), signal);
            } finally {
                part.isRunning = false;
            }
        };

        this.syncPromise = waitForSync(
            run(sync.tickets, onProgress => this.tickets.fetchAllUpdated({ onProgress, signal })),
            run(sync.orders, onProgress => this.orders.fetchAllUpdated({ onProgress, signal })),
        ).finally(() => {
            this.syncPromise = null;
            this.syncState = null;
        });

        return this.syncPromise;
    }

    async reload(): Promise<boolean> {
        this.closeRequests();
        const didDelete = await this.database.delete(true);
        if (didDelete) {
            this.reset();
            await this.loadWebshop();
            return true;
        }

        console.error('Failed to reload WebshopManager');
        return false;
    }

    private reset() {
        this.webshop = null;
        this.lastFetchedWebshop = null;
        this.webshopPromise = null;
        this.webshopFetchPromise = null;
        this.tickets.reset();
        this.orders.reset();
    }

    /**
     * Cancel all pending loading states and retries
     */
    closeRequests() {
        Request.cancelAll(this);
    }

    /**
     * Cancel all pending loading states and retries and close the database
     */
    closeDatabase() {
        this.syncController.abort();
        this.syncController = new AbortController();
        this.webshopPromise = null;
        this.webshopFetchPromise = null;
        this.closeRequests();
        this.orders.close();
        this.database.close();
    }

    async patchWebshop(patch: AutoEncoderPatchType<PrivateWebshop>) {
        const patched = await this.webshopApiClient.patch(patch);
        return this.updateWebshop(patched);
    }

    async updateWebshop(webshop: PrivateWebshop) {
        if (this.webshop) {
            this.webshop.deepSet(webshop);
        } else {
            this.webshop = webshop;
        }

        // Clone data and keep references
        this.context.organization!.webshops.find(w => w.id === this.preview.id)?.deepSet(webshop);
        this.updatePreview(webshop);
        new OrganizationManager(this.context).save().catch((e) => {
            void reportException({ error: e, boundary: 'browser.dashboard.webshop_save', logger });
            console.error(e);
        });

        try {
            await this.saveToDatabase(webshop);
        } catch (e) {
            // could fail in some unsupported browsers
            console.error(e);
        }
    }

    async loadWebshopFromDatabase(): Promise<PrivateWebshop | undefined> {
        const signal = this.syncSignal;
        const webshop = await this.getFromDatabase();
        signal.throwIfAborted();

        if (webshop) {
            // Clone data and keep references
            const current = this.context.organization?.webshops.find(w => w.id === this.preview.id);

            if (current) {
                current.set(webshop);
            }

            this.preview.set(webshop);
        }

        return webshop;
    }

    /**
     * Load the webshop without blocking.
     */
    backgroundReloadWebshop() {
        const signal = this.syncSignal;
        this.loadWebshop(false).catch((e) => {
            if (isSyncCancelled(signal, e)) {
                return;
            }
            void reportException({ error: e, boundary: 'browser.dashboard.webshop_reload', logger });
            console.error(e);
        });
    }

    async saveToDatabase(webshop: PrivateWebshop) {
        await this.settings.set(this.webshopStoreName, webshop.encode({ version: Version, medium: EncodeMedium.Database }));
    }

    /**
     * Try to get a webshop as fast as possible and also initiates a background update of the webshop
     * if it is updated too long ago.
     * The goal is to have a working webshop as soon as possible.
     * Set shouldRetry to true if you don't want network errors and want to wait indefinitely for a network connection if we don't have any cached webshops
     */
    async loadWebshopIfNeeded(shouldRetry = true, forceBackground = false): Promise<PrivateWebshop> {
        if (this.webshop) {
            // If too long ago, also initiate a background update

            if (forceBackground || !this.lastFetchedWebshop || this.lastFetchedWebshop < new Date(new Date().getTime() - 1000 * 60 * 15)) {
                // Do a background update if not yet already doing this
                this.backgroundReloadWebshop();
            }

            return this.webshop;
        }

        if (this.webshopPromise) {
            return this.webshopPromise;
        }

        const signal = this.syncSignal;
        this.webshopPromise = (async () => {
            // Try to get it from the database, also init a background fetch if it is too long ago
            try {
                const webshop = await this.loadWebshopFromDatabase();
                signal.throwIfAborted();
                if (webshop) {
                    if (this.webshop) {
                        this.webshop.set(webshop);
                    } else {
                        this.webshop = webshop;
                    }

                    if (forceBackground || !this.lastFetchedWebshop || this.lastFetchedWebshop < new Date(new Date().getTime() - 1000 * 60 * 15)) {
                        // Do a background update if not yet already doing this
                        this.backgroundReloadWebshop();
                    }
                    return webshop;
                }
            } catch (e) {
                signal.throwIfAborted();
                // Possible no database support
                console.error(e);

                // Do a normal fetch
            }

            return await this.loadWebshop(shouldRetry);
        })();

        return this.webshopPromise.finally(() => {
            if (!signal.aborted) {
                this.webshopPromise = null;
            }
        });
    }

    /**
     * Waits for the webshop, but not longer than this number of milliseconds. Without internet and without an offline copy
     * the webshop can keep loading until there is a connection.
     */
    async waitForWebshop(maximum: number): Promise<void> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([
                this.loadWebshopIfNeeded(false),
                new Promise(resolve => timer = setTimeout(resolve, maximum)),
            ]);
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * Force fetch a new webshop, but prevent fetching multiple times at the same time
     */
    async loadWebshop(shouldRetry = true): Promise<PrivateWebshop> {
        if (this.webshopFetchPromise) {
            return this.webshopFetchPromise;
        }

        const signal = this.syncSignal;
        this.webshopFetchPromise = (async () => {
            const webshop = await this.webshopApiClient.fetch(shouldRetry, signal);
            signal.throwIfAborted();
            this.saveToDatabase(webshop).catch((error: unknown) => {
                if (!isSyncCancelled(signal, error)) {
                    console.error(error);
                }
            });
            // Clone data and keep references
            this.context.organization!.webshops.find(w => w.id === this.preview.id)?.deepSet(webshop);
            this.updatePreview(webshop);

            this.lastFetchedWebshop = new Date();
            return webshop;
        })();

        return this.webshopFetchPromise.then((webshop: PrivateWebshop) => {
            signal.throwIfAborted();
            if (this.webshop) {
                this.webshop.set(webshop);
            } else {
                this.webshop = webshop;
            }
            return webshop;
        }).finally(() => {
            if (!signal.aborted) {
                this.webshopFetchPromise = null;
            }
        });
    }

    /**
     * Stream the orders of the local database, with their tickets attached.
     *
     * The tickets of an order live in their own store, so attaching them costs extra reads. They are
     * only read for the orders that the filter keeps, unless the filter itself needs them: pass
     * withTickets false if the callback does not look at them either (counting, for example).
     */
    async streamOrdersWithPatchedTickets(options: OrderStreamOptions): Promise<number> {
        let visited = 0;
        let remainingRefreshes: number | undefined;
        let lastRefresh: string | undefined;
        const page = { ...options };
        options.signal?.throwIfAborted();
        await this.orders.acceptRecoveredPayments(options.signal);
        while (true) {
            options.signal?.throwIfAborted();
            try {
                return visited + await this.streamOrderPage(page);
            } catch (error) {
                if (!(error instanceof StalePaymentError) || !error.orderId || error.orderId === lastRefresh || options.signal?.aborted) {
                    throw error;
                }
                const mutableIndex = options.sortItem && options.sortItem.key !== 'id';
                remainingRefreshes ??= mutableIndex ? 1 : options.ids?.length ?? await this.orders.countAll();
                if (remainingRefreshes <= 0) {
                    throw error;
                }
                remainingRefreshes--;
                lastRefresh = error.orderId;
                options.signal?.throwIfAborted();
                // A different tab can finish recovery after this stream started.
                const recovered = !error.invalidation && await this.orders.acceptRecoveredPayment(error.orderId, options.signal);
                options.signal?.throwIfAborted();
                const fresh = recovered || await this.orders.recoverPayment(error.orderId, error.invalidation, options.signal).catch((e) => {
                    if (isSyncAccessDenied(e)) {
                        throw e;
                    }
                    options.signal?.throwIfAborted();
                    void reportException({ error: e, boundary: 'browser.dashboard.webshop_orders_repo', logger });
                });
                // A mutable index can move the refreshed row across the cursor. Only
                // restart that scan if no callbacks have run.
                if (!fresh || (mutableIndex && error.delivered)) {
                    throw error;
                }
                if (mutableIndex) {
                    continue;
                }
                // Grouped reads use fixed IDs or primary key order. Resume just before
                // the stale row, preserving the original page size and visited count.
                visited += error.visited;
                if (options.ids) {
                    page.idOffset = (page.idOffset ?? 0) + error.visited;
                } else {
                    page.after = error.lastId ?? page.after;
                }
                if (page.limit) {
                    page.limit -= error.delivered;
                }
            }
        }
    }

    private async streamOrderPage(options: OrderStreamOptions): Promise<number> {
        options.signal?.throwIfAborted();
        const db = await this.database.get();
        const openTransaction = db.transaction([OrdersStore.storeName, WebshopSettingsStore.storeName, WebshopTicketsStore.storeName, WebshopTicketPatchesStore.storeName], 'readonly');
        const decoder = new IndexBoxDecoder(PrivateOrderWithTickets as Decoder<PrivateOrderWithTickets>);

        const needsTicketsForFilter = filterNeedsTickets(options.filter ?? null);
        const callbackNeedsTickets = options.withTickets ?? true;

        return this.orders.streamRaw({
            ...options,
            openTransaction,
            transform: async (rawOrder: any) => {
                let order: PrivateOrderWithTickets;

                try {
                    order = decoder.decode(new ObjectData(rawOrder, { version: Version, medium: EncodeMedium.Database }));
                } catch (e) {
                    // force fetch all again
                    this.orders.apiClient.clearLastFetchedOrder().catch(console.error);
                    throw e;
                }

                if (needsTicketsForFilter) {
                    order.tickets = await this.tickets.getForOrder(order.id, true, openTransaction);
                }

                return order;
            },
            callback: async (order: PrivateOrderWithTickets) => {
                if (callbackNeedsTickets && !needsTicketsForFilter) {
                    order.tickets = await this.tickets.getForOrder(order.id, true, openTransaction);
                }

                options.callback(order, openTransaction.db);
            },
        });
    }

    /**
     * Load the seating plan with patched tickets. A failed payment refresh only hides that reservation.
     */
    async getAllOrdersWithPatchedTickets(onCached?: (orders: PrivateOrderWithTickets[]) => void | Promise<void>): Promise<PrivateOrderWithTickets[]> {
        const signal = this.syncSignal;
        const stale = new Set<string>();
        const cached = await this.readSeatingOrders(stale, signal);
        signal.throwIfAborted();
        if (!stale.size) {
            return cached;
        }
        await onCached?.(cached);
        signal.throwIfAborted();
        await this.orders.refreshInvalidatedCandidates(stale, signal, { skipStalePayments: true });
        return this.readSeatingOrders(new Set(), signal);
    }

    private async readSeatingOrders(stale: Set<string>, signal: AbortSignal) {
        signal.throwIfAborted();
        const allOrders = await this.orders.getAllRaw(stale, signal);
        signal.throwIfAborted();
        const db = await this.database.get();
        signal.throwIfAborted();
        const openTransaction = db.transaction([WebshopTicketsStore.storeName, WebshopTicketPatchesStore.storeName], 'readonly');
        const decoder = new IndexBoxDecoder(PrivateOrderWithTickets as Decoder<PrivateOrderWithTickets>);

        return Promise.all(allOrders.map(async (rawOrder: any) => {
            let order: PrivateOrderWithTickets;

            try {
                order = decoder.decode(new ObjectData(rawOrder, { version: Version, medium: EncodeMedium.Database }));
            } catch (e) {
                // force fetch all again
                this.orders.apiClient.clearLastFetchedOrder().catch(console.error);
                throw e;
            }

            order.tickets = await this.tickets.getForOrder(order.id, true, openTransaction);
            signal.throwIfAborted();
            return order;
        }));
    }

    private async getFromDatabase(): Promise<PrivateWebshop | undefined> {
        const raw = await this.settings.get(this.webshopStoreName);
        if (raw === undefined) {
            return undefined;
        }

        return PrivateWebshop.decode(new ObjectData(raw, { version: Version, medium: EncodeMedium.Database }));
    }

    private updatePreview(webshop: PrivateWebshop) {
        // deepset does clear the products and categories on the webshop, therefore we need to restore them
        const products = webshop.products.slice();
        const categories = webshop.categories.slice();

        this.preview.deepSet(webshop);

        webshop.products = products;
        webshop.categories = categories;
    }
}

class WebshopApiClient {
    private readonly webshopId: string;
    private readonly context: SessionContext;

    constructor({ context, webshopId }: { context: SessionContext; webshopId: string }) {
        this.context = context;
        this.webshopId = webshopId;
    }

    async canRead(signal: AbortSignal) {
        const response = await withSyncRequest(signal, bag => this.context.authenticatedServer.request({
            method: 'GET',
            path: '/webshops',
            query: new LimitedFilteredRequest({ filter: { id: this.webshopId }, limit: 1 }),
            decoder: new PaginatedResponseDecoder(new ArrayDecoder(WebshopWithOrganization as Decoder<WebshopWithOrganization>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
            shouldRetry: false,
            owner: this,
            bag,
        }));
        return response.data.results.some(item => item.id === this.webshopId);
    }

    async fetch(shouldRetry: boolean, signal: AbortSignal): Promise<PrivateWebshop> {
        const response = await withSyncRequest(signal, bag => this.context.authenticatedServer.request({
            method: 'GET',
            path: '/webshop/' + this.webshopId,
            decoder: PrivateWebshop as Decoder<PrivateWebshop>,
            shouldRetry,
            owner: this,
            bag,
        }));

        return response.data;
    }

    async patch(webshopPatch: AutoEncoderPatchType<PrivateWebshop>) {
        const response = await this.context.authenticatedServer.request({
            method: 'PATCH',
            path: '/webshop/' + this.webshopId,
            body: webshopPatch,
            decoder: PrivateWebshop as Decoder<PrivateWebshop>,
            owner: this,
        });

        return response.data;
    }
}
