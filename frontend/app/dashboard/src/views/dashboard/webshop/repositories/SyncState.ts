import type { WebshopSettingsStore } from './WebshopSettingsStore';

/**
 * How recent an updatedAt must be for a sync to treat its second as still open.
 *
 * updatedAt is stored with a one-second resolution, so multiple items can share the exact same second.
 * When the last stored item was updated within this margin of now, the cursor starts one second before
 * its updatedAt, so a sibling item saved in that same second (which the query might not have seen yet)
 * is still fetched by the next sync. Once an item is older than this margin its second can no longer
 * receive writes. The margin must exceed any client/server clock skew and write-visibility lag.
 */
const WATERMARK_SAFETY_MARGIN_MS = 60 * 60 * 1000;

/**
 * Syncs fetch the items with updatedAt > cursor.updatedAt.
 * itemUpdatedAt is the updatedAt of the last stored item, missing in cursors stored by older versions.
 */
export type SyncCursor = { updatedAt: Date; itemUpdatedAt?: Date };

type SyncStateKeys = {
    cursor: 'lastFetchedOrder' | 'lastFetchedTicket';
    completed: 'ordersSyncCompleted' | 'ticketsSyncCompleted';
    lastSyncedAt: 'ordersLastSyncedAt' | 'ticketsLastSyncedAt';
};

/**
 * What this device stored of the orders or the tickets of a webshop, kept in the settings store.
 */
export class SyncState {
    /**
     * undefined until loaded
     */
    private cursor: SyncCursor | null | undefined = undefined;
    private _hasCompletedSync = false;
    private lastSyncedAt: Date | null = null;

    constructor(private readonly settingsStore: WebshopSettingsStore, private readonly keys: SyncStateKeys) {}

    get syncCursor(): SyncCursor | null {
        return this.cursor ?? null;
    }

    get hasCompletedSync() {
        return this._hasCompletedSync;
    }

    /**
     * When the last completed sync ended. Devices that completed a sync with an older version only have its cursor.
     */
    get lastUpdated(): Date | null {
        return this.lastSyncedAt ?? (this._hasCompletedSync ? this.cursor?.updatedAt ?? null : null);
    }

    reset() {
        this.cursor = undefined;
        this._hasCompletedSync = false;
        this.lastSyncedAt = null;
    }

    async load(signal?: AbortSignal) {
        if (this.cursor !== undefined) {
            return;
        }

        try {
            const cursor = await this.settingsStore.get<SyncCursor>(this.keys.cursor) ?? null;
            signal?.throwIfAborted();
            const completed = await this.settingsStore.get<boolean>(this.keys.completed);
            signal?.throwIfAborted();
            // Older versions only stored the cursor once a sync completed.
            const hasCompletedSync = completed ?? (cursor !== null);
            if (completed === undefined) {
                await this.settingsStore.set(this.keys.completed, hasCompletedSync);
                signal?.throwIfAborted();
            }
            const lastSyncedAt = await this.settingsStore.get<Date>(this.keys.lastSyncedAt) ?? null;
            signal?.throwIfAborted();
            this.cursor = cursor;
            this._hasCompletedSync = hasCompletedSync;
            this.lastSyncedAt = lastSyncedAt;
        } catch (e) {
            signal?.throwIfAborted();
            console.error(e);
            // Probably no database support. Ignore it and load everything.
            this.cursor = null;
        }
    }

    /**
     * Move the cursor after an item that is stored together with every item before it.
     * It starts one second early while more pages can follow, because they can contain items of the same second.
     */
    async setCursor(lastStoredUpdatedAt: Date, { isComplete }: { isComplete: boolean }) {
        const isSecondSealed = isComplete && lastStoredUpdatedAt.getTime() <= Date.now() - WATERMARK_SAFETY_MARGIN_MS;
        this.cursor = {
            updatedAt: isSecondSealed ? new Date(lastStoredUpdatedAt) : new Date(lastStoredUpdatedAt.getTime() - 1_000),
            itemUpdatedAt: new Date(lastStoredUpdatedAt),
        };
        await this.settingsStore.set(this.keys.cursor, this.cursor);
    }

    /** Keep the last stored cursor so the missing page can be retried. */
    setIncomplete(settings: IDBObjectStore) {
        this._hasCompletedSync = false;
        settings.put(false, this.keys.completed);
    }

    async setCompleted(signal?: AbortSignal) {
        this._hasCompletedSync = true;
        this.lastSyncedAt = new Date();
        await this.settingsStore.set(this.keys.completed, true);
        signal?.throwIfAborted();
        await this.settingsStore.set(this.keys.lastSyncedAt, this.lastSyncedAt);
    }

    /** Clearing a store must also invalidate its cursor, even when the caller cancels during commit. */
    clearInTransaction(settings: IDBObjectStore) {
        settings.put(null, this.keys.cursor);
        settings.put(false, this.keys.completed);
        settings.put(null, this.keys.lastSyncedAt);
        settings.transaction.addEventListener('complete', () => this.reset());
    }

    async clear() {
        this.cursor = null;
        this._hasCompletedSync = false;
        this.lastSyncedAt = null;
        await this.settingsStore.set(this.keys.cursor, null);
        await this.settingsStore.set(this.keys.completed, false);
        await this.settingsStore.set(this.keys.lastSyncedAt, null);
    }
}
