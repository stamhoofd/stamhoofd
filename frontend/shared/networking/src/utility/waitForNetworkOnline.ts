/**
 * Waits for the next browser `online` event or until the timeout expires, whichever comes first.
 * It does not check the current online status; resolving does not guarantee connectivity.
 *
 * @param timeout - Maximum wait in milliseconds. Defaults to 10 seconds.
 */
export function waitForNetworkOnline(timeout = 10000): Promise<void> {
    return new Promise((resolve) => {
        let resolved = false;
        const listener = function () {
            if (resolved) {
                return;
            }
            resolved = true;

            window.removeEventListener('online', listener);
            resolve();
        };
        window.addEventListener('online', listener);
        setTimeout(listener, timeout);
    });
}
