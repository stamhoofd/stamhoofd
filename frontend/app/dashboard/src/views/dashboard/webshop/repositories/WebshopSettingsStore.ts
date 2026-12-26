import { toRaw } from 'vue';
import type { WebshopDatabase, WebshopStoreName } from './WebshopDatabase';

// enum to prevent typos and keep overview of existing keys
export enum WebshopSettingsKeys {
    DisabledProducts = 'disabledProducts',
    Webshop = 'webshop',
    LastFetchedOrder = 'lastFetchedOrder',
    LastFetchedTicket = 'lastFetchedTicket',
    OrdersSyncCompleted = 'ordersSyncCompleted',
    TicketsSyncCompleted = 'ticketsSyncCompleted',
    OrdersLastSyncedAt = 'ordersLastSyncedAt',
    TicketsLastSyncedAt = 'ticketsLastSyncedAt',
    /**
     * Replaced by a new random value on every write to the orders store.
     */
    OrdersChangeToken = 'ordersChangeToken',
    /** [OrderFilterDetails, orderId] holds the nested fields used by local filters. */
    OrderFilterDetails = 'orderFilterDetails',
    OrderFilterDetailsToken = 'orderFilterDetailsToken',
    /** Ticket filters depend on both downloaded tickets and pending local scans. */
    TicketsChangeToken = 'ticketsChangeToken',
    /** Latest ticket write, also tracked per ticket to detect overlapping responses from any tab. */
    TicketPatchRevision = 'ticketPatchRevision',
    /** Latest local payment revision. [OrdersPaymentRevision, orderId] maps payment IDs to their revisions. */
    OrdersPaymentRevision = 'ordersPaymentRevision',
}

type WebshopSettingsKey = `${WebshopSettingsKeys}` | `orderAccessDenied:${string}`;

/**
 * Offline storage for webshop settings.
 */
export class WebshopSettingsStore {
    static readonly storeName: WebshopStoreName = 'settings';

    constructor(private readonly database: WebshopDatabase) {
    }

    async set(key: WebshopSettingsKey, value: any, connection?: IDBDatabase) {
        const db = connection ?? await this.database.get();

        return new Promise<void>((resolve, reject) => {
            const transaction = db.transaction([WebshopSettingsStore.storeName], 'readwrite');

            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error ?? new Error('Webshop settings write aborted'));

            const objectStore = transaction.objectStore(WebshopSettingsStore.storeName);

            // Unref potential proxies here
            objectStore.put(toRaw(value), key);
        });
    }

    /** A slow access check must not remove a more recent denial written by another tab. */
    async clearDenialIfUnchanged(key: `orderAccessDenied:${string}`, expected: string | boolean) {
        const db = await this.database.get();
        return new Promise<boolean>((resolve, reject) => {
            const transaction = db.transaction([WebshopSettingsStore.storeName], 'readwrite');
            const store = transaction.objectStore(WebshopSettingsStore.storeName);
            const request = store.get(key);
            let allowed = false;
            request.onsuccess = () => {
                if (request.result === expected) {
                    store.delete(key);
                    allowed = true;
                } else {
                    allowed = !request.result;
                }
            };
            transaction.oncomplete = () => resolve(allowed);
            transaction.onabort = () => reject(transaction.error);
        });
    }

    async get<T = any>(key: WebshopSettingsKey, connection?: IDBDatabase): Promise<T | undefined> {
        if (connection) {
            return this.read(connection, key);
        }

        const db = await this.database.get();
        try {
            return await this.read<T>(db, key);
        } catch (error) {
            // The browser can close a connection without reporting it. Retry once on a new connection.
            if (!this.database.closeLost(db)) {
                throw error;
            }
            return this.read(await this.database.get(), key);
        }
    }

    private read<T>(db: IDBDatabase, key: WebshopSettingsKey) {
        return new Promise<T | undefined>((resolve, reject) => {
            const transaction = db.transaction([WebshopSettingsStore.storeName], 'readonly');

            transaction.onabort = () => reject(transaction.error ?? new Error('Webshop settings read aborted'));

            const objectStore = transaction.objectStore(WebshopSettingsStore.storeName);
            const request = objectStore.get(key);

            request.onsuccess = () => {
                resolve(request.result as T | undefined);
            };
        });
    }
}
