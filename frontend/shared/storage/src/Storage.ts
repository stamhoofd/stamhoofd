/** Async-shaped string storage; missing keys return null. Implementations may throw/reject on storage failures. */
export interface KeyValueContainer {
    setItem(key: string, value: string): Promise<void>;
    getItem(key: string): Promise<string | null>;
    removeItem(key: string): Promise<void>;
    keysWithPrefix?(prefix: string): string[];
}

/** Browser localStorage adapter; operations run synchronously before returning a resolved promise. */
export class LocalStorage implements KeyValueContainer {
    keysWithPrefix(prefix: string) {
        return Object.keys(localStorage).filter(key => key.startsWith(prefix));
    }

    setItem(key: string, value: string) {
        localStorage.setItem(key, value);
        return Promise.resolve();
    }

    getItem(key: string) {
        return Promise.resolve(localStorage.getItem(key));
    }

    removeItem(key: string) {
        return Promise.resolve(localStorage.removeItem(key));
    }
}

/**
 * Overridable storage roles, not isolated namespaces: browser defaults all use the
 * same localStorage keys. Native bootstrap may replace containers. The `secure`
 * name expresses intended use, not a browser encryption/security guarantee.
 */
export class Storage {
    /**
     * For general data that could be lost
     */
    static keyValue: KeyValueContainer = new LocalStorage();

    /**
     * Use for access tokens and keys
     */
    static secure: KeyValueContainer = new LocalStorage();

    /**
     * Use for lots of keys
     */
    static keychain: KeyValueContainer = new LocalStorage();

    // TODO: database storage here for caching data and keeping it available offline
}
