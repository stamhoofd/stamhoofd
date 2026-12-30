import { onBeforeUnmount, onMounted, ref } from 'vue';

const interval = 15 * 1000;
/** Reading many orders keeps the browser busy, so it then waits this many times longer than the last update took. */
const pauseFactor = 10;

/**
 * Calls `update` again and again while the page is visible and online, and right away when the user comes back to it.
 * `isLive` is false while the last update failed or there is no internet.
 */
export function useLiveUpdates(update: () => Promise<void>) {
    const isLive = ref(false);
    const isStarted = ref(false);
    let timer: ReturnType<typeof setTimeout> | null = null;
    let isRunning = false;
    let isClosed = false;
    let duration = 0;

    function schedule() {
        if (timer) {
            clearTimeout(timer);
        }
        timer = isStarted.value ? setTimeout(run, Math.max(interval, duration * pauseFactor)) : null;
    }

    function run() {
        updateIfVisible().catch(console.error);
    }

    async function updateIfVisible() {
        // Continues with the event that ends this
        if (!isStarted.value || isRunning || document.visibilityState !== 'visible' || !navigator.onLine) {
            return;
        }
        isRunning = true;
        const startedAt = performance.now();
        try {
            await update();
            isLive.value = navigator.onLine;
        } catch {
            isLive.value = false;
        } finally {
            isRunning = false;
            duration = performance.now() - startedAt;
            schedule();
        }
    }

    function onOffline() {
        isLive.value = false;
    }

    onMounted(() => {
        document.addEventListener('visibilitychange', run);
        window.addEventListener('online', run);
        window.addEventListener('offline', onOffline);
    });

    function stop() {
        isStarted.value = false;
        schedule();
    }

    onBeforeUnmount(() => {
        isClosed = true;
        stop();
        document.removeEventListener('visibilitychange', run);
        window.removeEventListener('online', run);
        window.removeEventListener('offline', onOffline);
    });

    return {
        isLive,
        isStarted,
        /** The first update follows after the interval. `isUpToDate` is false when what is shown now can be old. Does nothing when the page is closed. */
        start(isUpToDate: boolean) {
            if (isClosed) {
                return;
            }
            isStarted.value = true;
            isLive.value = isUpToDate && navigator.onLine;
            schedule();
        },
        stop,
    };
}
