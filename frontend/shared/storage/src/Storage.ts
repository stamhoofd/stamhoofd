/**
 * Stores string values by key. Callers encode and decode structured values.
 * Use `await` inside `try` to catch both synchronous throws and rejected promises from adapters.
 */
export interface KeyValueContainer {
    /** Stores a value, replacing any value already stored under the key. Resolves when the write completes. */
    setItem(key: string, value: string): Promise<void>;

    /** Reads a stored value. Resolves to `null` if the key is missing. */
    getItem(key: string): Promise<string | null>;

    /** Deletes a value by key. Removing a missing key has no effect. */
    removeItem(key: string): Promise<void>;
    keysWithPrefix?(prefix: string): string[];
}

/**
 * Adapts the current origin's browser `localStorage` to {@link KeyValueContainer}.
 * Each operation accesses `localStorage` before returning a resolved promise, so browser
 * storage errors throw synchronously.
 */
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
 * Provides shared storage roles that app bootstrap can replace before consumers read or write data.
 * The default adapters all use the same browser `localStorage` keys, so a key used
 * through one role is visible through the others. Replacing an adapter does not move stored data.
 */
export class Storage {
    /** Stores preferences and cached data that callers can recover or replace if lost. */
    static keyValue: KeyValueContainer = new LocalStorage();

    /**
     * Stores session data such as access tokens and keys.
     * The default browser adapter provides no additional protection or encryption.
     */
    static secure: KeyValueContainer = new LocalStorage();

    /**
     * Provides a separate adapter slot for collections of keys.
     * Mobile bootstrap uses the same Capacitor Preferences store as {@link Storage.secure}.
     */
    static keychain: KeyValueContainer = new LocalStorage();

    // TODO: database storage here for caching data and keeping it available offline
}
