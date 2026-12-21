/**
 * An IndexedDB upgrade waits for every connection to the previous version to close.
 * Only the tab that actually upgraded owns the lock. Keep its connection open until
 * the server receipt is stored. The browser also closes it if the tab disappears.
 *
 * Use a separate, empty database so a slow request never blocks offline scans.
 */
async function acquirePatchLock(name: string, signal?: AbortSignal): Promise<IDBDatabase> {
    let version: number | undefined;
    while (true) {
        signal?.throwIfAborted();
        const lock = await new Promise<IDBDatabase | null>((resolve, reject) => {
            const request = indexedDB.open(name, version);
            let acquired = false;
            const cancel = () => reject(signal?.reason);
            signal?.addEventListener('abort', cancel, { once: true });
            request.onupgradeneeded = () => {
                acquired = true;
            };
            request.onerror = (event) => {
                signal?.removeEventListener('abort', cancel);
                if (request.error?.name === 'VersionError') {
                    // Another writer already passed the requested version.
                    event.preventDefault();
                    version = undefined;
                    resolve(null);
                } else {
                    reject(request.error);
                }
            };
            request.onsuccess = () => {
                signal?.removeEventListener('abort', cancel);
                const db = request.result;
                if (acquired && !signal?.aborted) {
                    resolve(db);
                } else {
                    version = db.version + 1;
                    db.close();
                    resolve(null);
                }
            };
        });
        if (lock) {
            return lock;
        }
    }
}

export async function withTicketPatchLock(name: string, signal: AbortSignal | undefined, save: () => Promise<void>) {
    if (navigator.locks) {
        return navigator.locks.request(name, { signal }, save);
    }
    const lock = await acquirePatchLock(name, signal);
    try {
        signal?.throwIfAborted();
        await save();
    } finally {
        lock.close();
    }
}
