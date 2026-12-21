import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, ObjectData } from '@stamhoofd/common-encoding';
import { isSimpleErrors, SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { EventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import type { ObjectFetcher } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import { fetchAll } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { CountFilteredRequest, PrivateOrderWithTickets, SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { CountResponse, LimitedFilteredRequest, PaginatedResponseDecoder, SortItemDirection, TicketPrivate, Version } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { v4 as uuidv4 } from 'uuid';
import type { WebshopDatabase, WebshopStoreName } from './WebshopDatabase';
import { OrdersStore } from './WebshopOrdersRepo';
import { WebshopSettingsKeys, WebshopSettingsStore } from './WebshopSettingsStore';
import type { ProgressListener, SyncProgress, withSyncRequest } from './syncProgress';
import { countSyncItems, finishPageDownload, getNewItemsFilter, SharedSync, SINGLE_FETCH_TIMEOUT_MS } from './syncProgress';
import { SyncState } from './SyncState';
import { withTicketPatchLock } from './withTicketPatchLock';

type ScanConfirmation = { db: IDBDatabase; patches: AutoEncoderPatchType<TicketPrivate>[] };

/**
 * Responsible for webshop ticket operations (including patches).
 */
export class WebshopTicketsRepo {
    readonly eventBus = new EventBus<string, TicketPrivate[]>();
    readonly patchesEventBus = new EventBus<string, AutoEncoderPatchType<TicketPrivate>[]>();

    private readonly database: WebshopDatabase;
    private readonly store: WebshopTicketsStore;
    private readonly sync = new SharedSync();
    private readonly patchesStore: WebshopTicketPatchesStore;
    private readonly apiClient: WebshopTicketsApiClient;
    private readonly settingsStore: WebshopSettingsStore;

    private readonly patchSync = new SharedSync();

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
     * Whether a sync completed on this device since the offline tickets were last cleared.
     */
    get hasCompletedSync() {
        return this.apiClient.state.hasCompletedSync;
    }

    private readonly getSyncSignal: () => AbortSignal;
    private readonly assertAccess: (signal: AbortSignal) => Promise<void>;

    private readonly trackOrderAccess: <T>(request: Promise<T>, signal: AbortSignal, connection: IDBDatabase | null) => Promise<T>;

    constructor({ database, context, settingsStore, webshopId, getSyncSignal, assertAccess, trackOrderAccess }: {
        database: WebshopDatabase;
        context: SessionContext;
        settingsStore: WebshopSettingsStore;
        webshopId: string;
        getSyncSignal: () => AbortSignal;
        assertAccess: (signal: AbortSignal) => Promise<void>;
        trackOrderAccess: <T>(request: Promise<T>, signal: AbortSignal, connection: IDBDatabase | null) => Promise<T>;
    }, read: typeof withSyncRequest) {
        this.database = database;
        this.getSyncSignal = getSyncSignal;
        this.assertAccess = assertAccess;
        this.trackOrderAccess = trackOrderAccess;
        this.settingsStore = settingsStore;
        this.apiClient = new WebshopTicketsApiClient({ context, settingsStore, webshopId }, read);
        this.store = new WebshopTicketsStore({ database });
        this.patchesStore = new WebshopTicketPatchesStore({ database });
    }

    reset() {
        this.apiClient.reset();
    }

    /** Unfiltered rows already receive local scans in place. Ticket filters also depend on local writes. */
    async getChangeToken(includeLocal: boolean) {
        if (includeLocal) {
            return this.settingsStore.get<string>(WebshopSettingsKeys.TicketsChangeToken);
        }
        // The webshop can close while the token is being read. Only compare with writes on this connection.
        const db = await this.database.get();
        const token = await this.settingsStore.get<string>(WebshopSettingsKeys.TicketsChangeToken, db);
        if (!token) {
            return token;
        }
        const local = localTicketWrites.get(db);
        return local?.token === token ? local.external : token;
    }

    /** Local events cannot update rows that have been read but are not yet in the table. */
    captureLocalVersion(db: IDBDatabase) {
        const version: LocalTicketVersion = localTicketWrites.get(db) ?? {};
        localTicketWrites.set(db, version);
        return (orders: readonly PrivateOrderWithTickets[]) => {
            if (!version.next) {
                return [];
            }
            const orderIds = new Set<string>();
            const secrets = new Set<string>();
            for (let change: LocalTicketVersion['next'] = version.next; change; change = change.version.next) {
                for (const id of change.orderIds ?? []) {
                    orderIds.add(id);
                }
                for (const secret of change.secrets) {
                    secrets.add(secret);
                }
            }
            return orders.filter(order => orderIds.has(order.id) || order.tickets.some(ticket => secrets.has(ticket.secret)));
        };
    }

    /**
     * Fetch all the updated tickets from the server and store them in the offline database.
     * @param onProgress called while a sync of more than one page of new tickets is running
     */
    async fetchAllUpdated({ onProgress, signal = this.getSyncSignal() }: { onProgress?: ProgressListener; signal?: AbortSignal } = {}): Promise<void> {
        return this.sync.run(async report => this.fetchAllUpdatedNow(report, signal), onProgress);
    }

    /** Other views can start a download while the order list is already visible. */
    get pendingDownload() {
        return this.sync.isRunning ? this.sync.waitUntilIdle() : undefined;
    }

    private async storeDownloaded(tickets: TicketPrivate[], revision: number, { signal, confirmation }: { signal?: AbortSignal; confirmation?: ScanConfirmation }) {
        const conflicts = new Map<string, string | undefined>();
        const accepted = await this.store.putAll(tickets, { source: revision, conflicts, confirmation });
        signal?.throwIfAborted();
        // Publish each commit immediately. An unrelated scan may supersede it during verification.
        if (accepted.length) {
            await this.eventBus.sendEvent('fetched', accepted);
        }
        await this.verifyConflicts(conflicts, signal);
    }

    private async verifyConflicts(conflicts: ReadonlyMap<string, string | undefined>, signal?: AbortSignal) {
        if (!conflicts.size) {
            return;
        }

        // Server timestamps have second precision. Verify all ties before advancing the cursor.
        signal?.throwIfAborted();
        const current = await this.settingsStore.get<number>(WebshopSettingsKeys.TicketPatchRevision) ?? 0;
        signal?.throwIfAborted();
        const secrets = [...conflicts.keys()];
        const verified: TicketPrivate[] = [];
        // A PATCH can contain more scans than a single ticket query allows.
        for (let offset = 0; offset < secrets.length; offset += 100) {
            verified.push(...await this.apiClient.getBySecrets(secrets.slice(offset, offset + 100), signal));
            signal?.throwIfAborted();
        }
        const returned = new Set(verified.map(ticket => ticket.secret));
        if (returned.size !== conflicts.size || verified.length !== conflicts.size || !verified.every(ticket => conflicts.has(ticket.secret))) {
            throw new Error('Ticket missing during scan verification');
        }

        const repeated = new Map<string, string | undefined>();
        const saved = await this.store.putAll(verified, { source: current, conflicts: repeated, verifying: conflicts });
        signal?.throwIfAborted();
        if (saved.length) {
            await this.eventBus.sendEvent('fetched', saved);
        }
        if (repeated.size) {
            throw new Error('Ticket changed again during scan verification');
        }
    }

    private async fetchAllUpdatedNow(onProgress: (progress: SyncProgress) => void, signal?: AbortSignal): Promise<void> {
        let lastTicket = null as TicketPrivate | null;

        let stored = Promise.resolve();

        const onResultsReceived = async (tickets: TicketPrivate[], revision: number): Promise<void> => {
            if (tickets.length) {
                const lastOfPage = tickets[tickets.length - 1];
                lastTicket = lastOfPage;
                // Offline lookups (e.g. while scanning) wait for every queued write, so never queue more than one page
                await stored;
                signal?.throwIfAborted();
                stored = this.storeDownloaded(tickets, revision, { signal }).then(async () => {
                    // Moving the cursor once this page and all pages before it are stored lets an interrupted sync resume here
                    signal?.throwIfAborted();
                    await this.apiClient.state.setCursor(new Date(lastOfPage.updatedAt), { isComplete: false });
                });
                // Observe a rejection even while the next page is in flight. Awaiting stored still propagates it.
                void stored.catch(() => undefined);
            }
        };

        signal?.throwIfAborted();
        const download = this.apiClient.getAllUpdated({ isFetchAll: false, onResultsReceived, onProgress, signal });
        await finishPageDownload(download, () => stored);

        if (lastTicket) {
            signal?.throwIfAborted();
            await this.apiClient.state.setCursor(new Date(lastTicket.updatedAt), { isComplete: true });
        }

        signal?.throwIfAborted();
        await this.apiClient.state.setCompleted(signal);
    }

    /**
     * Fetch a single ticket from the server and store it in the offline database, without moving the sync cursor.
     * @returns undefined if the ticket does not exist
     */
    async fetchBySecret(secret: string): Promise<TicketPrivate | undefined> {
        const signal = this.getSyncSignal();
        const revision = await this.settingsStore.get<number>(WebshopSettingsKeys.TicketPatchRevision) ?? 0;
        const ticket = await this.apiClient.getBySecret(secret, signal);
        signal?.throwIfAborted();
        if (!ticket) {
            return undefined;
        }

        await this.storeDownloaded([ticket], revision, { signal });
        signal?.throwIfAborted();
        return this.get(secret);
    }

    /**
     * Get all the tickets for an order (that are stored in the offline database).
     */
    async getForOrder(orderId: string, withPatches = true, openTransaction?: IDBTransaction) {
        const signal = this.getSyncSignal();
        // A confirmation stores the new scan and removes its patch atomically.
        // Both reads need the same snapshot, including outside an order stream.
        const transaction = openTransaction ?? (withPatches ? await this.ticketReadTransaction() : undefined);
        const tickets = await this.store.getForOrder(orderId, transaction);
        if (!openTransaction) {
            signal?.throwIfAborted();
        }

        if (!withPatches) {
            return tickets.filter(t => !t.deletedAt);
        }

        const patchedTickets = await this.withPendingPatches(tickets, transaction);
        return patchedTickets.filter(t => !t.deletedAt);
    }

    async getForOrders(ids: string[], signal: AbortSignal, connection?: IDBDatabase) {
        signal.throwIfAborted();
        const transaction = await this.ticketReadTransaction(connection);
        signal.throwIfAborted();
        return Promise.all(ids.map(id => this.getForOrder(id, true, transaction)));
    }

    private async ticketReadTransaction(connection?: IDBDatabase) {
        const db = connection ?? await this.database.get();
        return db.transaction([WebshopTicketsStore.storeName, WebshopTicketPatchesStore.storeName], 'readonly');
    }

    /** Refresh a selection from one snapshot, including pending scans in other tabs. */
    async refreshOrders(orders: Pick<PrivateOrderWithTickets, 'id' | 'tickets'>[], db: IDBDatabase, signal: AbortSignal) {
        signal.throwIfAborted();
        // Reserve full-store reads for selections covering at least half the webshop.
        if (orders.length <= 100 || orders.length * 2 < await this.database.countStore(OrdersStore.storeName)) {
            const updated = await this.getForOrders(orders.map(order => order.id), signal, db);
            signal.throwIfAborted();
            for (const [index, order] of orders.entries()) {
                order.tickets = updated[index];
            }
            return;
        }

        signal.throwIfAborted();
        const transaction = await this.ticketReadTransaction(db);
        const tickets = transaction.objectStore(WebshopTicketsStore.storeName).getAll();
        const patches = transaction.objectStore(WebshopTicketPatchesStore.storeName).getAll();
        await new Promise<void>((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error ?? new Error('Ticket refresh aborted'));
        });
        signal.throwIfAborted();
        const byOrder = new Map(orders.map(order => [order.id, [] as TicketPrivate[]]));
        const pending = new Map(patches.result.map(patch => [patch.secret, patch]));
        const decoder = TicketPrivate.patchType() as Decoder<AutoEncoderPatchType<TicketPrivate>>;
        for (const raw of tickets.result) {
            const orderId: unknown = raw.orderId;
            const list = typeof orderId === 'string' ? byOrder.get(orderId) : undefined;
            if (!list) {
                continue;
            }
            const ticket = TicketPrivate.decode(new ObjectData(raw, { version: Version }));
            const patch = pending.get(ticket.secret);
            const current = patch ? ticket.patch(decoder.decode(new ObjectData(patch, { version: Version }))) : ticket;
            if (!current.deletedAt) {
                list.push(current);
            }
        }
        for (const order of orders) {
            order.tickets = byOrder.get(order.id)!;
        }
    }

    /** Keep deletions in the result so listeners can remove those tickets from loaded orders. */
    async withPendingPatches(tickets: TicketPrivate[], openTransaction?: IDBTransaction) {
        return this.patchesStore.applyTo(tickets, openTransaction);
    }

    get canScan() {
        return this.apiClient.canScan(this.database.userId);
    }

    assertCanScan() {
        if (!this.canScan) {
            throw new SimpleError({
                code: 'permission_denied',
                message: 'Cannot scan tickets for this webshop',
                human: $t('Je hebt geen toestemming om tickets te scannen voor deze webshop.'),
            });
        }
    }

    /**
     * Put all the patches in the offline database and try to save them to the server.
     */
    async putPatches(patches: AutoEncoderPatchType<TicketPrivate>[], expected?: ReadonlyMap<string, Date | null>) {
        if (patches.length === 0) {
            return;
        }

        const signal = this.getSyncSignal();
        await this.assertAccess(signal);
        this.assertCanScan();

        // First save the patch in the local database
        await this.patchesStore.putAll(patches, expected);
        if (signal?.aborted) {
            return;
        }
        await this.patchesEventBus.sendEvent('patched', patches);
        if (signal?.aborted) {
            return;
        }

        // Try to save all remaining patches to the server (once)
        // Don't wait
        this.trySavePatches().catch(reportCaughtException('browser.dashboard.webshop_tickets_repo'));
    }

    /**
     * Put the patch in the offline database and try to save it to the server.
     */
    async putPatch(patch: AutoEncoderPatchType<TicketPrivate>, expectedScannedAt?: Date | null) {
        const expected = expectedScannedAt === undefined ? undefined : new Map([[patch.secret!, expectedScannedAt]]);
        await this.putPatches([patch], expected);
    }

    /**
     * Get a ticket from the offline database.
     */
    async get(secret: string, withPatches = true): Promise<TicketPrivate | undefined> {
        const signal = this.getSyncSignal();
        const transaction = withPatches ? await this.ticketReadTransaction() : undefined;
        const ticket = await this.store.get(secret, transaction);
        signal?.throwIfAborted();
        if (!withPatches || !ticket) {
            return ticket;
        }

        const patch = await this.patchesStore.get(secret, transaction);

        if (!patch) {
            return ticket;
        }

        return ticket.patch(patch);
    }

    /**
     * Save the offline patches to the server:
     * - Get all offline patches (from indexed db)
     * - Patch them in the backend
     * - Store the patched tickets
     * - Clear the offline patches that did not change while saving
     */
    async trySavePatches(): Promise<void> {
        if (!this.apiClient.canScan(this.database.userId)) {
            return;
        }
        const signal = this.getSyncSignal();
        try {
            await this.patchSync.run(async () => {
                signal?.throwIfAborted();
                // Avoid opening a lock database on every background sync of an empty queue.
                if (!navigator.locks && !(await this.patchesStore.getAll()).length) {
                    return;
                }
                // Read the queue again under the lock, after the previous writer stored its receipt.
                await withTicketPatchLock(this.database.databaseName + ':ticket-patches', signal, () => this.savePendingPatches(signal));
            });
        } catch (error) {
            // Keep unsent scans for the next sync when offline or closing the webshop.
            if (!signal?.aborted && !Request.isNetworkError(error as Error)) {
                throw error;
            }
        }
    }

    private async savePendingPatches(signal: AbortSignal) {
        while (!signal?.aborted && this.apiClient.canScan(this.database.userId)) {
            const patches = await this.patchesStore.getAll();
            if (!patches.length || signal?.aborted) {
                return;
            }
            await this.database.withWriteConnection((db) => {
                if (!db) {
                    throw new DOMException('Webshop closed', 'AbortError');
                }
                return this.patchAllTickets({ db, patches }, signal);
            });
        }
    }

    async streamAll(callback: (ticket: TicketPrivate) => void, signal?: AbortSignal): Promise<void> {
        signal?.throwIfAborted();
        const transaction = await this.ticketReadTransaction();
        // Statistics and graphs must see the same local scans as the order list.
        // Read pending patches once, in the same snapshot as the ticket cursor.
        const pending = new Map<string, AutoEncoderPatchType<TicketPrivate>>();
        await this.patchesStore.streamAll((patch) => {
            pending.set(patch.secret!, patch);
        }, signal, transaction);
        await this.store.streamAll((ticket) => {
            const patch = pending.get(ticket.secret);
            callback(patch && patch.id === ticket.id ? ticket.patch(patch) : ticket);
        }, signal, transaction);
    }

    async streamAllPatches(callback: (ticket: AutoEncoderPatchType<TicketPrivate>) => void): Promise<void> {
        await this.patchesStore.streamAll(callback);
    }

    /**
     * Patch all tickets in the backend and store them in the database.
     */
    private async patchAllTickets(confirmation: ScanConfirmation, signal: AbortSignal) {
        signal?.throwIfAborted();
        const { patches } = confirmation;
        const revision = await this.settingsStore.get<number>(WebshopSettingsKeys.TicketPatchRevision) ?? 0;
        signal?.throwIfAborted();
        // Both the session and scan permissions may have changed while waiting for the lock.
        await this.assertAccess(signal);
        if (!this.apiClient.canScan(this.database.userId)) {
            return;
        }
        let patched: TicketPrivate[];
        try {
            // The endpoint uses permission_denied for lost organization access,
            // not_found for scan-only restrictions and ticket_not_found for missing IDs.
            patched = await this.trackOrderAccess(this.apiClient.patchAll(patches), signal, confirmation.db);
        } catch (e) {
            // The endpoint reports missing IDs only after saving every valid ticket.
            // Never replay those successful scans on the next connection.
            const errors = isSimpleErrors(e) ? e.errors : e instanceof SimpleError ? [e] : [];
            if (errors.length && errors.every(error => error.hasCode('ticket_not_found') && error.field)) {
                const missing = new Set(errors.map(error => error.field));
                const { accepted, conflicts } = await this.store.confirmPartialBatch(confirmation, revision, missing);
                if (!signal?.aborted) {
                    if (accepted.length) {
                        await this.eventBus.sendEvent('fetched', accepted);
                    }
                    try {
                        await this.verifyConflicts(conflicts, signal);
                    } catch (error) {
                        // An offline verification must not hide the missing tickets in this batch.
                        if (!Request.isNetworkError(error)) {
                            throw error;
                        }
                    }
                }
            }
            throw e;
        }

        // The server accepted the scans. Commit the receipt before honouring cancellation.
        await this.storeDownloaded(patched, revision, { confirmation, signal });
    }
}

// Full tickets can introduce a new ticket for an order. Patches only identify an existing ticket.
type TicketChanges = { orderIds?: Set<string>; secrets: Set<string> };
type LocalTicketVersion = {
    token?: string;
    external?: string;
    // Only pending pages hold older versions. The latest one retains no history.
    next?: TicketChanges & { version: LocalTicketVersion };
};
const localTicketWrites = new WeakMap<IDBDatabase, LocalTicketVersion>();

function ticketWriteTransaction(db: IDBDatabase, changes: TicketChanges, ...stores: WebshopStoreName[]) {
    const transaction = db.transaction([...stores, WebshopSettingsStore.storeName], 'readwrite');
    const settings = transaction.objectStore(WebshopSettingsStore.storeName);
    const previous = settings.get(WebshopSettingsKeys.TicketsChangeToken);
    const token = uuidv4();
    settings.put(token, WebshopSettingsKeys.TicketsChangeToken);
    transaction.addEventListener('complete', () => {
        // Keep the last external version across consecutive writes on this connection.
        const local = localTicketWrites.get(db);
        const external = local && local.token === previous.result ? local.external : previous.result;
        const version = { token, external };
        if (local) {
            local.next = { ...changes, version };
        }
        localTicketWrites.set(db, version);
    });
    return transaction;
}

function readTicketCursor(request: IDBRequest<IDBCursorWithValue | null>, visit: (cursor: IDBCursorWithValue) => void, { shared, signal }: { shared?: boolean; signal?: AbortSignal } = {}) {
    const transaction = request.transaction!;
    return new Promise<void>((resolve, reject) => {
        const aborted = () => reject(transaction.error ?? new Error('Ticket read aborted'));
        transaction.addEventListener('abort', aborted, { once: true });
        if (!shared) {
            transaction.addEventListener('complete', () => resolve(), { once: true });
        }
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            try {
                signal?.throwIfAborted();
                const cursor = request.result;
                if (cursor) {
                    visit(cursor);
                    cursor.continue();
                } else if (shared) {
                    // The caller still needs this transaction to read the other store.
                    transaction.removeEventListener('abort', aborted);
                    resolve();
                }
            } catch (error) {
                reject(error);
            }
        };
    });
}

/**
 * Responsible for offline storage of webshop tickets.
 */
export class WebshopTicketsStore {
    static readonly storeName: WebshopStoreName = 'tickets';
    private readonly database: WebshopDatabase;

    constructor({ database }: { database: WebshopDatabase }) {
        this.database = database;
    }

    async getForOrder(orderId: string, openTransaction?: IDBTransaction) {
        const transaction = openTransaction ?? (await this.database.get()).transaction([WebshopTicketsStore.storeName], 'readonly');
        const tickets: TicketPrivate[] = [];
        const orderIndex = transaction.objectStore(WebshopTicketsStore.storeName).index('orderId');
        await readTicketCursor(orderIndex.openCursor(IDBKeyRange.only(orderId)), (cursor) => {
            tickets.push(TicketPrivate.decode(new ObjectData(cursor.value, { version: Version })));
        }, { shared: !!openTransaction });
        return tickets;
    }

    async get(secret: string, openTransaction?: IDBTransaction): Promise<TicketPrivate | undefined> {
        const rawItem = await this.database.getItemFromStore({ storeName: WebshopTicketsStore.storeName, id: secret, openTransaction });
        if (rawItem) {
            return (TicketPrivate as Decoder<TicketPrivate>).decode(new ObjectData(rawItem, { version: Version }));
        }

        return undefined;
    }

    async streamAll(callback: (ticket: TicketPrivate) => void, signal?: AbortSignal, openTransaction?: IDBTransaction): Promise<void> {
        signal?.throwIfAborted();
        const transaction = openTransaction ?? (await this.database.get()).transaction(WebshopTicketsStore.storeName, 'readonly');
        signal?.throwIfAborted();
        const store = transaction.objectStore(WebshopTicketsStore.storeName);
        await readTicketCursor(store.openCursor(), (cursor) => {
            const ticket = TicketPrivate.decode(new ObjectData(cursor.value, { version: Version }));
            if (!ticket.deletedAt) {
                callback(ticket);
            }
        }, { signal });
    }

    /** Mixed responses contain no ticket bodies. Commit the receipt and keep a
     * conservative local scan state until concurrent downloads can be verified. */
    async confirmPartialBatch({ db, patches }: ScanConfirmation, revision: number, missing: ReadonlySet<string | null | undefined>) {
        return new Promise<{ accepted: TicketPrivate[]; conflicts: Map<string, string | undefined> }>((resolve, reject) => {
            const secrets = new Set<string>();
            const transaction = ticketWriteTransaction(db, { secrets }, WebshopTicketsStore.storeName, WebshopTicketPatchesStore.storeName);
            WebshopTicketPatchesStore.deleteIfUnchanged(transaction, patches, secrets);
            const tickets = transaction.objectStore(WebshopTicketsStore.storeName);
            const settings = transaction.objectStore(WebshopSettingsStore.storeName);
            const accepted: TicketPrivate[] = [];
            const conflicts = new Map<string, string | undefined>();
            transaction.oncomplete = () => resolve({ accepted, conflicts });
            transaction.onabort = () => reject(transaction.error ?? new Error('Ticket confirmation aborted'));
            const key = WebshopSettingsKeys.TicketPatchRevision;
            const latest = settings.get(key);
            latest.onsuccess = () => {
                const next = (latest.result ?? 0) + 1;
                settings.put(next, key);
                for (const patch of patches) {
                    const rejected = missing.has(patch.id);
                    const written = settings.get([key, patch.id]);
                    const read = tickets.get(patch.secret!);
                    read.onsuccess = () => {
                        if (!read.result) {
                            if (!rejected) {
                                conflicts.set(patch.secret!, undefined);
                            }
                            return;
                        }
                        const ticket = TicketPrivate.decode(new ObjectData(read.result, { version: Version }));
                        if (ticket.id !== patch.id) {
                            return;
                        }
                        if (rejected) {
                            tickets.delete(ticket.secret);
                            settings.put(next, [key, ticket.id]);
                            ticket.deletedAt = new Date();
                            accepted.push(ticket);
                            return;
                        }
                        const updated = ticket.patch(patch);
                        const encoded = updated.encode({ version: Version });
                        if ((written.result ?? 0) > revision) {
                            // A stale download must not undo an accepted scan. Conversely,
                            // don't remove an existing scan for an unverified correction.
                            if (ticket.scannedAt || !updated.scannedAt) {
                                conflicts.set(ticket.secret, JSON.stringify(read.result));
                                return;
                            }
                            conflicts.set(ticket.secret, JSON.stringify(encoded));
                        }
                        tickets.put(encoded);
                        settings.put(next, [key, updated.id]);
                        secrets.add(ticket.secret);
                        accepted.push(updated);
                    };
                }
            };
        });
    }

    async putAll(tickets: TicketPrivate[], { source, conflicts, verifying, confirmation }: {
        source?: number;
        conflicts?: Map<string, string | undefined>;
        verifying?: ReadonlyMap<string, string | undefined>;
        confirmation?: ScanConfirmation;
    } = {}) {
        const db = confirmation?.db ?? await this.database.get();

        return new Promise<TicketPrivate[]>((resolve, reject) => {
            const orderIds = new Set<string>();
            const secrets = new Set<string>();
            const transaction = confirmation
                ? ticketWriteTransaction(db, { orderIds, secrets }, WebshopTicketsStore.storeName, WebshopTicketPatchesStore.storeName)
                : ticketWriteTransaction(db, { orderIds, secrets }, WebshopTicketsStore.storeName);
            if (confirmation) {
                WebshopTicketPatchesStore.deleteIfUnchanged(transaction, confirmation.patches, secrets);
            }
            const store = transaction.objectStore(WebshopTicketsStore.storeName);
            const settings = transaction.objectStore(WebshopSettingsStore.storeName);
            const accepted: TicketPrivate[] = [];
            transaction.oncomplete = () => resolve(accepted);
            transaction.onabort = () => reject(transaction.error ?? new Error('Ticket write aborted'));

            // Downloads and PATCH responses can both race with another tab. Record their
            // revisions in the write transaction, including deletions without a ticket row.
            const key = WebshopSettingsKeys.TicketPatchRevision;
            const latest = settings.get(key);
            latest.onsuccess = () => {
                const revision: number = latest.result ?? 0;
                const save = (ticket: TicketPrivate) => {
                    orderIds.add(ticket.orderId);
                    secrets.add(ticket.secret);
                    if (ticket.deletedAt) {
                        store.delete(ticket.secret);
                    } else {
                        store.put(ticket.encode({ version: Version }));
                    }
                    settings.put(revision + 1, [key, ticket.id]);
                    accepted.push(ticket);
                };
                settings.put(revision + 1, key);
                if (source === undefined || (!verifying && revision === source)) {
                    tickets.forEach(save);
                    return;
                }
                for (const ticket of tickets) {
                    const written = settings.get([key, ticket.id]);
                    written.onsuccess = () => {
                        const unchanged = (written.result ?? 0) <= source;
                        if (!verifying && unchanged) {
                            save(ticket);
                            return;
                        }
                        const read = store.get(ticket.secret);
                        read.onsuccess = () => {
                            const encoded = JSON.stringify(read.result);
                            if (verifying && unchanged && verifying.get(ticket.secret) === encoded) {
                                save(ticket);
                                return;
                            }
                            if (!read.result) {
                                conflicts?.set(ticket.secret, undefined);
                                return;
                            }
                            const stored = TicketPrivate.decode(new ObjectData(read.result, { version: Version }));
                            if (ticket.updatedAt > stored.updatedAt) {
                                save(ticket);
                            } else if (ticket.updatedAt.getTime() === stored.updatedAt.getTime()
                                && JSON.stringify(ticket.encode({ version: Version })) !== encoded) {
                                // A confirmed scan must remain usable offline if verification fails.
                                // Never clear a stored scan on a tied undo without verifying first.
                                if (confirmation && ticket.scannedAt && !stored.scannedAt) {
                                    save(ticket);
                                    conflicts?.set(ticket.secret, JSON.stringify(ticket.encode({ version: Version })));
                                } else {
                                    conflicts?.set(ticket.secret, encoded);
                                }
                            } else {
                                // Other tabs commit to IndexedDB without notifying this tab's listeners.
                                accepted.push(stored);
                            }
                        };
                    };
                }
            };
        });
    }
}

/**
 * Responsible for offline storage of webshop ticket patches.
 */
export class WebshopTicketPatchesStore {
    static readonly storeName: WebshopStoreName = 'ticketPatches';
    private readonly database: WebshopDatabase;

    constructor({ database }: { database: WebshopDatabase }) {
        this.database = database;
    }

    async applyTo(tickets: TicketPrivate[], openTransaction?: IDBTransaction) {
        if (!tickets.length) {
            return [];
        }
        const transaction = openTransaction ?? (await this.database.get()).transaction([WebshopTicketPatchesStore.storeName], 'readonly');
        return Promise.all(tickets.map(async (ticket) => {
            const patch = await this.get(ticket.secret, transaction);
            return patch ? ticket.patch(patch) : ticket;
        }));
    }

    /**
     * Delete the patches, except the ones that were replaced in the meantime.
     */
    static deleteIfUnchanged(transaction: IDBTransaction, patches: AutoEncoderPatchType<TicketPrivate>[], secrets: Set<string>) {
        const decoder = TicketPrivate.patchType() as Decoder<AutoEncoderPatchType<TicketPrivate>>;
        const encode = (patch: AutoEncoderPatchType<TicketPrivate>) => JSON.stringify(patch.encode({ version: Version }));
        const store = transaction.objectStore(WebshopTicketPatchesStore.storeName);
        for (const patch of patches) {
            const request = store.get(patch.secret!);
            request.onsuccess = () => {
                if (request.result === undefined) {
                    return;
                }
                const current = decoder.decode(new ObjectData(request.result, { version: Version }));
                if (encode(current) === encode(patch)) {
                    secrets.add(patch.secret!);
                    store.delete(patch.secret!);
                }
            };
        }
    }

    async streamAll(callback: (ticket: AutoEncoderPatchType<TicketPrivate>) => void, signal?: AbortSignal, openTransaction?: IDBTransaction): Promise<void> {
        signal?.throwIfAborted();
        const transaction = openTransaction ?? (await this.database.get()).transaction(WebshopTicketPatchesStore.storeName, 'readonly');
        const store = transaction.objectStore(WebshopTicketPatchesStore.storeName);
        const decoder = TicketPrivate.patchType() as Decoder<AutoEncoderPatchType<TicketPrivate>>;
        await readTicketCursor(store.openCursor(), (cursor) => {
            callback(decoder.decode(new ObjectData(cursor.value, { version: Version })));
        }, { shared: !!openTransaction, signal });
    }

    async get(secret: string, openTransaction?: IDBTransaction): Promise<AutoEncoderPatchType<TicketPrivate> | undefined> {
        const rawItem = await this.database.getItemFromStore({ storeName: WebshopTicketPatchesStore.storeName, id: secret, openTransaction });
        if (rawItem) {
            return (TicketPrivate.patchType() as Decoder<AutoEncoderPatchType<TicketPrivate>>).decode(new ObjectData(rawItem, { version: Version }));
        }

        return undefined;
    }

    async getAll(): Promise<AutoEncoderPatchType<TicketPrivate>[]> {
        const db = await this.database.get();
        const transaction = db.transaction(WebshopTicketPatchesStore.storeName, 'readonly');
        const request = transaction.objectStore(WebshopTicketPatchesStore.storeName).getAll();
        await new Promise<void>((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error ?? new Error('Ticket patch read aborted'));
        });

        // Decode outside the IndexedDB callback so a corrupt record rejects the
        // read and releases the cross-tab lock held by the writer.
        const decoder = TicketPrivate.patchType() as Decoder<AutoEncoderPatchType<TicketPrivate>>;
        return new ArrayDecoder(decoder).decode(new ObjectData(request.result, { version: Version }));
    }

    private async checkScanStatus(transaction: IDBTransaction, patch: AutoEncoderPatchType<TicketPrivate>, expected: Date | null) {
        const tickets = new WebshopTicketsStore({ database: this.database });
        const [ticket, pending] = await Promise.all([tickets.get(patch.secret!, transaction), this.get(patch.secret!, transaction)]);
        if (!ticket || ticket.deletedAt || ticket.id !== patch.id) {
            throw new SimpleError({
                code: 'ticket_not_found',
                message: 'Ticket no longer available',
                human: $t('Dit ticket is niet meer beschikbaar. Vernieuw de bestelling.'),
            });
        }
        const current = pending?.scannedAt === undefined ? ticket.scannedAt : pending.scannedAt;
        if (current?.getTime() !== expected?.getTime()) {
            throw new SimpleError({
                code: 'ticket_scan_changed',
                message: 'Ticket scan status changed since opening',
                human: current ? $t('Dit ticket is al gescand. Controleer het ticket opnieuw.') : $t('De scan van dit ticket is ongedaan gemaakt. Controleer het ticket opnieuw.'),
            });
        }
    }

    async putAll(patches: AutoEncoderPatchType<TicketPrivate>[], expected?: ReadonlyMap<string, Date | null>) {
        const db = await this.database.get();

        return new Promise<void>((resolve, reject) => {
            const secrets = new Set(patches.map(patch => patch.secret!));
            const transaction = ticketWriteTransaction(db, { secrets }, WebshopTicketPatchesStore.storeName, WebshopTicketsStore.storeName);

            let conflict: unknown;
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(conflict ?? transaction.error ?? new Error('Ticket patch write aborted'));

            // Check and write under the same lock. Aborting also rolls back the
            // ticket revision and any earlier writes in this batch.
            const ticketPatches = transaction.objectStore(WebshopTicketPatchesStore.storeName);
            const abort = (error: unknown) => {
                if (!conflict) {
                    conflict = error;
                    transaction.abort();
                }
            };

            for (const patch of patches) {
                // Both reads precede the put in this transaction. A mismatch rolls back the batch.
                const scannedAt = expected?.get(patch.secret!);
                if (scannedAt !== undefined) {
                    this.checkScanStatus(transaction, patch, scannedAt).catch(abort);
                }
                ticketPatches.put(patch.encode({ version: Version }));
            }
        });
    }
}

/**
 * Responsible webshop tickets network operations.
 */
class WebshopTicketsApiClient {
    private _isFetching = false;
    readonly state: SyncState;

    private readonly webshopId: string;
    private readonly context: SessionContext;
    private readonly settingsStore: WebshopSettingsStore;

    get isFetching() {
        return this._isFetching;
    }

    constructor({ context, settingsStore, webshopId }: { context: SessionContext; settingsStore: WebshopSettingsStore; webshopId: string }, private readonly read: typeof withSyncRequest) {
        this.context = context;
        this.settingsStore = settingsStore;
        this.webshopId = webshopId;
        this.state = new SyncState(settingsStore, { cursor: 'lastFetchedTicket', completed: 'ticketsSyncCompleted', lastSyncedAt: 'ticketsLastSyncedAt' });
    }

    reset() {
        this._isFetching = false;
        this.state.reset();
    }

    async getAllUpdated({ isFetchAll, onResultsReceived, onProgress, signal }: { signal?: AbortSignal; isFetchAll?: boolean; onResultsReceived: (results: TicketPrivate[], revision: number) => Promise<void> | void; onProgress?: (progress: SyncProgress) => void }): Promise<void> {
        // TODO: clear local database if resetting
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

    private async download({ isFetchAll, onResultsReceived, onProgress, signal }: Parameters<WebshopTicketsApiClient['getAllUpdated']>[0]) {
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

        const filteredRequest = new LimitedFilteredRequest({
            limit: 100,
            filter,
        });

        // fetchAll delivers each page before requesting the next. A scan confirmed
        // during an earlier page may already have been undone by another device.
        let pageRevision = 0;
        const fetcher: ObjectFetcher<TicketPrivate> = {
            extendSort(): SortList {
                // fetchAll does clear list anyway, no need to assert
                return [
                    { key: 'updatedAt', order: SortItemDirection.ASC },
                    { key: 'id', order: SortItemDirection.ASC },
                ];
            },
            fetch: async (data: LimitedFilteredRequest) => {
                signal?.throwIfAborted();
                pageRevision = await this.settingsStore.get<number>(WebshopSettingsKeys.TicketPatchRevision) ?? 0;
                const response = await this.read(signal, bag => this.context.authenticatedServer.request({
                    method: 'GET',
                    path: '/webshop/tickets/private',
                    decoder: new PaginatedResponseDecoder(new ArrayDecoder(TicketPrivate as Decoder<TicketPrivate>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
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
                    path: '/webshop/tickets/private/count',
                    decoder: CountResponse as Decoder<CountResponse>,
                    query: data,
                    shouldRetry: false,
                    owner: this,
                    bag,
                }));
                return response.data.count;
            },
        };

        await fetchAll(filteredRequest, fetcher, {
            onResultsReceived: tickets => onResultsReceived(tickets, pageRevision),
            ...(onProgress
                ? {
                        countAfterFirstPage: async () => countSyncItems(fetcher, filter, newItemsFilter, signal),
                        onProgress: (count: number, total: number) => onProgress({ count, total }),
                    }
                : {}),
        });
    }

    async getBySecret(secret: string, signal?: AbortSignal): Promise<TicketPrivate | undefined> {
        return (await this.getBySecrets([secret], signal))[0];
    }

    async getBySecrets(secrets: string[], signal?: AbortSignal): Promise<TicketPrivate[]> {
        const response = await this.read(signal, bag => this.context.authenticatedServer.request({
            method: 'GET',
            path: '/webshop/tickets/private',
            decoder: new PaginatedResponseDecoder(new ArrayDecoder(TicketPrivate as Decoder<TicketPrivate>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
            query: new LimitedFilteredRequest({
                filter: { webshopId: this.webshopId, secret: secrets.length === 1 ? secrets[0] : { $in: secrets } },
                limit: secrets.length,
            }),
            shouldRetry: false,
            timeout: SINGLE_FETCH_TIMEOUT_MS,
            owner: this,
            bag,
        }));
        return response.data.results;
    }

    canScan(userId: string | undefined) {
        return !!userId && this.context.user?.id === userId && this.context.auth.canAccessWebshopTickets({ id: this.webshopId }, PermissionLevel.Write);
    }

    async patchAll(patches: AutoEncoderPatchType<TicketPrivate>[]) {
        const response = await this.context.authenticatedServer.request({
            method: 'PATCH',
            path: '/webshop/' + this.webshopId + '/tickets/private',
            decoder: new ArrayDecoder(TicketPrivate as Decoder<TicketPrivate>),
            body: patches,
            shouldRetry: false,
            owner: this,
        });

        return response.data;
    }
}
