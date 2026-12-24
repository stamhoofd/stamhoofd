import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { Request, RequestBag } from '@stamhoofd/common-networking';
import type { ObjectFetcher } from '@stamhoofd/components/tables/classes/ObjectFetcher';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { CountFilteredRequest } from '@stamhoofd/structures';
import { toRaw } from 'vue';

export type SyncProgress = { count: number; total: number };

/**
 * A scanned ticket waits for a single fetch, so it should fail fast on a bad connection.
 */
export const SINGLE_FETCH_TIMEOUT_MS = 5_000;

export function isSyncCancelled(signal: AbortSignal, error: unknown) {
    return signal.aborted || Request.isAbortError(error) || (error instanceof DOMException && error.name === 'AbortError');
}

export function isSyncAccessDenied(error: unknown): error is SimpleError | SimpleErrors {
    if (error instanceof SimpleErrors) {
        return error.errors.some(isSyncAccessDenied);
    }
    return error instanceof SimpleError && (error.statusCode === 401 || error.statusCode === 403
        || error.code === 'permission_denied' || error.code === 'not_authenticated' || error.code === 'invalid_scope');
}

// A mixed response must never hide a permission error behind a temporary failure.
export function syncFailureKind(error: unknown) {
    if (error instanceof SimpleErrors) {
        if (error.errors.length && error.errors.every(item => Request.isNetworkError(item))) {
            return 'network';
        }
        // JSON errors omit the HTTP status. Only accept the server's transient codes.
        if (error.errors.length && error.errors.every(item => item.code === 'internal_error' || item.code === 'SHUTDOWN')) {
            return 'temporary';
        }
    } else if (Request.isNetworkError(error)) {
        return 'network';
    } else if (error instanceof SimpleError && (
        error.code === 'loading_failed'
        || (error.code === 'http_status_error' && error.statusCode !== undefined && error.statusCode >= 500 && error.statusCode < 600)
    )) {
        return 'temporary';
    }
    return 'permanent';
}

/** Offline fallback is safe only when every failed operation allows it. */
export async function waitForSync(...operations: Promise<void>[]) {
    const results = await Promise.allSettled(operations);
    throwSyncFailures(results.filter(result => result.status === 'rejected').map(result => result.reason as unknown));
}

export function throwSyncFailures(failures: unknown[]) {
    if (failures.length) {
        const failure = failures.find(isSyncAccessDenied)
            ?? failures.find(error => syncFailureKind(error) === 'permanent')
            ?? failures.find(error => syncFailureKind(error) === 'temporary')
            ?? failures[0];
        throw failure;
    }
}

/** The last write is known only after the download stops delivering pages, even on failure. */
export function finishPageDownload(download: Promise<void>, lastWrite: () => Promise<void>) {
    return waitForSync(download.then(lastWrite, lastWrite), download);
}

// Progress counts can outlive the last page, so keep the abort listener until each request settles.
export async function withSyncRequest<T>(signal: AbortSignal | undefined, request: (bag?: RequestBag) => Promise<T>): Promise<T> {
    if (!signal) {
        return request();
    }
    signal.throwIfAborted();
    const bag = new RequestBag();
    const cancel = () => bag.cancel();
    signal.addEventListener('abort', cancel, { once: true });
    try {
        const response = await request(bag);
        signal.throwIfAborted();
        return response;
    } finally {
        signal.removeEventListener('abort', cancel);
    }
}

/**
 * Matches the items of a sync that are newer than the last stored item, null if nothing is stored yet.
 */
export function getNewItemsFilter(webshopId: string, lastStoredUpdatedAt: Date | null): StamhoofdFilter | null {
    return lastStoredUpdatedAt ? { webshopId, updatedAt: { $gt: lastStoredUpdatedAt } } : null;
}

/**
 * Counts the items of a sync, or returns null if none of them are new to the offline database.
 *
 * @param newItemsFilter matches the items of the sync that are not stored yet, null if none are stored
 */
export async function countSyncItems<T>(fetcher: ObjectFetcher<T>, filter: StamhoofdFilter, newItemsFilter: StamhoofdFilter | null, signal?: AbortSignal): Promise<number | null> {
    try {
        const [all, newItems] = await Promise.all([
            fetcher.fetchCount(new CountFilteredRequest({ filter })),
            newItemsFilter ? fetcher.fetchCount(new CountFilteredRequest({ filter: newItemsFilter })) : null,
        ]);
        return newItems === 0 ? null : all;
    } catch (error) {
        if (signal && isSyncCancelled(signal, error)) {
            return null;
        }
        throw error;
    }
}

/**
 * Receives null when a next sync starts, to clear the progress of the previous one
 */
export type ProgressListener = (progress: SyncProgress | null) => void;

type RunningSync = {
    promise: Promise<void>;
    progress: SyncProgress | null;
    listeners: ProgressListener[];
};

/**
 * Runs one sync at a time. A caller that starts a sync while one is running receives the progress of that sync,
 * and then waits for one more sync, because the running one might have started before the changes the caller needs.
 * All callers that arrive during the same sync share that next sync.
 */
export class SharedSync {
    private running: RunningSync | null = null;
    private next: { promise: Promise<void>; listeners: ProgressListener[] } | null = null;

    get isRunning() {
        return this.running !== null;
    }

    /**
     * Resolves once no sync is running, regardless of its result.
     */
    async waitUntilIdle() {
        while (this.running) {
            await this.running.promise.catch(() => {});
        }
    }

    async run(sync: (onProgress: (progress: SyncProgress) => void) => Promise<void>, onProgress?: ProgressListener): Promise<void> {
        const running = this.running;
        if (!running) {
            return this.start(sync, onProgress ? [onProgress] : []);
        }

        if (onProgress) {
            running.listeners.push(onProgress);
            if (running.progress) {
                onProgress(running.progress);
            }
        }

        if (!this.next) {
            const listeners: ProgressListener[] = [];
            this.next = {
                listeners,
                promise: running.promise.catch(() => {}).then(async () => {
                    this.next = null;
                    for (const listener of listeners) {
                        listener(null);
                    }
                    await this.start(sync, listeners);
                }),
            };
        }
        if (onProgress) {
            this.next.listeners.push(onProgress);
        }
        return this.next.promise;
    }

    private async start(sync: (onProgress: (progress: SyncProgress) => void) => Promise<void>, listeners: ProgressListener[]): Promise<void> {
        const running: RunningSync = {
            promise: Promise.resolve(),
            progress: null,
            listeners,
        };
        running.promise = sync((progress) => {
            running.progress = progress;
            for (const listener of running.listeners) {
                listener(progress);
            }
        }).finally(() => {
            if (toRaw(this.running) === running) {
                this.running = null;
            }
        });
        this.running = running;
        return running.promise;
    }
}
