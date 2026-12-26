import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { SimpleError } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PrivatePayment } from '@stamhoofd/structures';
import { Version } from '@stamhoofd/structures';
import { OrderIndexedDBIndex } from '../ordersIndexedDBSorters';

type ObjectStoreInitFunction = (options: { oldVersion: number; database: IDBDatabase; transaction: IDBTransaction | null }) => void;
export type UnsavedPaymentUpdate = {
    /** Revision observed before the PATCH, for comparing same-second payments across tabs. */
    baseRevision: number;
    /** Published failure token, including the recovery round shared with other tabs. */
    token?: string;
    /** Identifies this write even when storage cannot publish a shared token. */
    localToken?: string;
    payments: ReadonlyMap<string, PrivatePayment>;
};
type UnsavedPayments = Map<string, UnsavedPaymentUpdate>;
const noUnsavedPayments: UnsavedPayments = new Map();

/**
 * Offline database for storing webshop data (separate database for each webshop).
 */
export class WebshopDatabase {
    readonly databaseName: string;
    readonly userId?: string;
    // When IndexedDB itself rejects writes, other connections to this webshop still need to
    // know which orders cannot be used until their payment data has been refreshed.
    private static readonly failedWrites = new Map<string, UnsavedPayments>();

    private getPromise: Promise<IDBDatabase> | null = null;
    private cancelOpen?: () => void;
    private openError: SimpleError | null = null;
    private readonly writes = new Map<IDBDatabase, number>();
    private _database: IDBDatabase | null = null;
    private lost: IDBDatabase | null = null;
    private hasOpened = false;
    private isDeleting = false;

    constructor({ webshopId, userId }: { webshopId: string; userId?: string }) {
        this.userId = userId;
        this.databaseName = 'webshop-' + webshopId;
    }

    get unsavedPayments(): ReadonlyMap<string, UnsavedPaymentUpdate> {
        return WebshopDatabase.failedWrites.get(this.databaseName) ?? noUnsavedPayments;
    }

    setUnsavedPayments(id: string, update: UnsavedPaymentUpdate | null) {
        const orders: UnsavedPayments = WebshopDatabase.failedWrites.get(this.databaseName) ?? new Map();
        if (update) {
            orders.set(id, update);
            WebshopDatabase.failedWrites.set(this.databaseName, orders);
        } else if (orders.delete(id) && !orders.size) {
            WebshopDatabase.failedWrites.delete(this.databaseName);
        }
    }

    /**
     * Whether the database is supported by the browser.
     * @returns true if the database is supported
     */
    async isSupported(): Promise<boolean> {
        try {
            await this.get();
            return true;
        } catch {
            return false;
        }
    }

    /**
     * Get the indexed database.
     */
    async get(): Promise<IDBDatabase> {
        if (this._database) {
            return this._database;
        }

        if (this.openError) {
            throw this.openError;
        }

        if (this.getPromise) {
            return this.getPromise;
        }

        // Open a connection with our database
        const opening = new Promise<IDBDatabase>((resolve, reject) => {
            const version = Version;
            let resolved = false;

            const DBOpenRequest = window.indexedDB.open(this.databaseName, version);

            this.cancelOpen = () => {
                if (!resolved) {
                    resolved = true;
                    reject(new DOMException('Webshop closed', 'AbortError'));
                }
            };

            DBOpenRequest.onsuccess = () => {
                // An open request cannot be cancelled. A late connection must not replace a new one.
                if (resolved) {
                    DBOpenRequest.result.close();
                    return;
                }
                resolved = true;
                const database = DBOpenRequest.result;
                this._database = database;
                this.hasOpened = true;
                // The browser closed the connection, for example while the phone was locked
                database.onclose = () => this.closeLost(database);
                resolve(database);
            };

            DBOpenRequest.onblocked = function (e) {
                if (resolved) {
                    return;
                }
                console.log('DB open blocked', e);
                new Toast($t('%PW'), 'error red').setHide(15 * 1000).show();
            };

            DBOpenRequest.onerror = (event) => {
                if (resolved) {
                    return;
                }
                resolved = true;
                console.error(event);

                // Keep failing until the webshop is opened again. The sync cursors in memory still describe the deleted
                // data, so a sync into a new database would mark a partial download as complete.
                this.openError = new SimpleError({
                    code: 'not_supported',
                    message: 'Failed to open the webshop database',
                    human: $t('%PU'),
                });

                // Try to delete this database if something goes wrong
                this.delete().catch(reportCaughtException('browser.dashboard.webshop_database'));
                reject(this.openError);
            };

            DBOpenRequest.onupgradeneeded = (event: IDBVersionChangeEvent) => {
                if (resolved) {
                    DBOpenRequest.transaction?.abort();
                    return;
                }
                if (this.hasOpened && event.oldVersion === 0) {
                    // The browser removed the data while the webshop was open. Fail like any other open error: the sync
                    // cursors in memory still describe the removed data.
                    DBOpenRequest.transaction?.abort();
                    return;
                }
                const database: IDBDatabase = DBOpenRequest.result;

                console.info('Database upgrade', event.oldVersion, event.newVersion);

                this.initStores({ database, transaction: DBOpenRequest.transaction, event });
            };

            // Timeout
            // Sometimes a browser hangs when trying to open a database. We cannot wait forever...
            setTimeout(() => {
                if (!resolved) {
                    resolved = true;
                    // Abort
                    reject(new SimpleError({
                        code: 'not_supported',
                        message: 'Opening the webshop database timed out',
                        human: $t('%PV'),
                    }));
                }
            }, 2000);
        });

        this.getPromise = opening;
        try {
            return await opening;
        } finally {
            if (this.getPromise === opening) {
                this.getPromise = null;
                this.cancelOpen = undefined;
            }
        }
    }

    async getItemFromStore({ storeName, id, openTransaction }: { storeName: string; id: string; openTransaction?: IDBTransaction }) {
        const transaction = openTransaction ?? (await this.get()).transaction([storeName], 'readonly');
        return new Promise<any | undefined>((resolve, reject) => {
            // The error of a request also reaches the onerror of its transaction, which an openTransaction's owner handles
            if (!openTransaction) {
                transaction.onerror = (event) => {
                    reject(event);
                };
            }

            const objectStore = transaction.objectStore(storeName);

            const request = objectStore.get(id);
            request.onerror = () => reject(request.error);

            request.onsuccess = () => {
                const rawResult = request.result;

                if (rawResult) {
                    resolve(rawResult);
                    return;
                }

                resolve(undefined);
            };
        });
    }

    /** A submitted write must be acknowledged on the same connection even if the view closes. */
    async withWriteConnection<T>(write: (db: IDBDatabase | null) => Promise<T>): Promise<T> {
        const db = this._database;
        if (!db) {
            // An order can still be submitted online when the local cache is unavailable.
            return write(null);
        }
        const writes = this.writes;
        writes.set(db, (writes.get(db) ?? 0) + 1);
        try {
            return await write(db);
        } finally {
            const remaining = writes.get(db)! - 1;
            if (remaining) {
                writes.set(db, remaining);
            } else {
                writes.delete(db);
                if (this._database !== db) {
                    db.close();
                }
            }
        }
    }

    close() {
        this.cancelOpen?.();
        this.cancelOpen = undefined;
        this.getPromise = null;
        if (this._database && !this.writes.has(this._database)) {
            this._database.close();
        }
        this._database = null;
        this.lost = null;
    }

    /**
     * Drop a connection that stopped working, so the next use opens a new one.
     * @returns false if we closed the connection ourselves
     */
    closeLost(connection: IDBDatabase): boolean {
        if (this._database === connection) {
            this.close();
            this.lost = connection;
        }
        return this.lost === connection;
    }

    /**
     * Delete the database.
     * @param shouldRetry Whether to retry if the deletion is blocked (can happen if the database is not closed yet)
     */
    async delete(shouldRetry = false): Promise<boolean> {
        if (this.isDeleting) {
            return false;
        }
        try {
            this.isDeleting = true;
            this.close();
            const request = window.indexedDB.deleteDatabase(this.databaseName);

            const deletePromise = new Promise<void>((resolve, reject) => {
                request.onsuccess = () => {
                    resolve();
                };

                request.onerror = (event) => {
                    reject(event);
                };

                request.onblocked = () => {
                    if (shouldRetry) {
                        // retry after 2 seconds
                        console.log('Deletion of "' + this.databaseName + '" is blocked, retrying...');
                        setTimeout(() => {
                            this.delete(false).then((didDelete) => {
                                if (didDelete) {
                                    resolve();
                                    return;
                                }

                                reject();
                            }).catch((error) => {
                                reject(error);
                            });
                        }, 2000);
                        return;
                    }

                    reject(new Error(`Deletion of "${this.databaseName}" is blocked – close all open connections first.`));
                    return;
                };
            });

            await deletePromise;
            this.hasOpened = false;
            WebshopDatabase.failedWrites.delete(this.databaseName);
            this.isDeleting = false;
            return true;
        } catch (e) {
            console.error(e);
            this.isDeleting = false;
            return false;
        }
    }

    /**
     * Count the items in a store.
     * @param storeName
     * @returns the number of items in a store
     */
    async countStore(storeName: WebshopStoreName): Promise<number> {
        const db = await this.get();

        const countPromise = new Promise<number>((resolve, reject) => {
            const transaction = db.transaction([storeName], 'readonly');

            transaction.onerror = (event) => {
                // Don't forget to handle errors!
                reject(event);
            };

            const countRequest = transaction.objectStore(storeName).count();
            countRequest.onsuccess = () => {
                resolve(countRequest.result);
            };
        });

        return await countPromise;
    }

    /**
     * Init all the stores in the database.
     */
    private initStores({ database, transaction, event }: { database: IDBDatabase; transaction: IDBTransaction | null; event: IDBVersionChangeEvent }) {
        const storeInitializers: ObjectStoreInitFunction[] = [initOrdersStore, initWebshopTicketsStore, initWebshopTicketPatchesStore, initWebshopSettingsStore];

        for (const initStore of storeInitializers) {
            initStore({ oldVersion: event.oldVersion, database, transaction });
        }
    }
}

export type WebshopStoreName = 'orders' | 'tickets' | 'ticketPatches' | 'settings';

function initOrdersStore({ oldVersion, database, transaction }: { oldVersion: number; database: IDBDatabase; transaction: IDBTransaction | null }) {
    const storeName: WebshopStoreName = 'orders';

    if (oldVersion < 394) {
        // delete store if exists
        if (database.objectStoreNames.contains(storeName)) {
            console.log('delete store ', storeName);
            database.deleteObjectStore(storeName);
        }

        // create new store
        const newStore = database.createObjectStore(storeName, { keyPath: 'value.id' });

        // create indexes

        // typescript will show an error if an index is missing
        const indexes: Record<OrderIndexedDBIndex, IDBIndexParameters & { keyPath: string | Iterable<string> }>
        // auto generate indexes for generated indexes
            = Object.fromEntries(Object.values(OrderIndexedDBIndex).map((index) => {
                return [index, { unique: false, keyPath: `indexes.${index}` }];
            })) as Record<OrderIndexedDBIndex, IDBIndexParameters & { keyPath: string | Iterable<string> }>
            ;

        Object.entries(indexes).forEach(([index, options]) => {
            newStore.createIndex(index, options.keyPath ?? index, options);
        });
    } else if (transaction) {
        const storeToClear = transaction.objectStore(storeName);
        storeToClear.clear();
    }
}

function initWebshopSettingsStore({ oldVersion, database, transaction }: { oldVersion: number; database: IDBDatabase; transaction: IDBTransaction | null }) {
    const storeName: WebshopStoreName = 'settings';

    if (oldVersion < 1) {
        database.createObjectStore(storeName, { });
    } else if (transaction) {
        const storeToClear = transaction.objectStore(storeName);
        storeToClear.clear();
    }
}

function initWebshopTicketsStore({ oldVersion, database, transaction }: { oldVersion: number; database: IDBDatabase; transaction: IDBTransaction | null }) {
    const storeName: WebshopStoreName = 'tickets';

    if (oldVersion < 114) {
        // delete store if exists
        if (database.objectStoreNames.contains(storeName)) {
            console.log('delete store ', storeName);
            database.deleteObjectStore(storeName);
        }

        // create new store
        const newStore = database.createObjectStore(storeName, { keyPath: 'secret' });

        // create indexes
        newStore.createIndex('orderId', 'orderId', { unique: false });
    } else if (transaction) {
        const storeToClear = transaction.objectStore(storeName);
        storeToClear.clear();
    }
}

function initWebshopTicketPatchesStore({ oldVersion, database, transaction }: { oldVersion: number; database: IDBDatabase; transaction: IDBTransaction | null }) {
    const storeName: WebshopStoreName = 'ticketPatches';

    if (oldVersion < 1) {
        database.createObjectStore(storeName, { keyPath: 'secret' });
    } else if (transaction) {
        const storeToClear = transaction.objectStore(storeName);
        storeToClear.clear();
    }
}
