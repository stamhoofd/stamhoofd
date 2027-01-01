import { logs } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { deleteOldCarts, releaseExpired } from './release.js';

const logger = logs.getLogger('@stamhoofd/backend-reservations');
const interval = 500;
const cleanUpInterval = 60 * 60 * 1000;
/** The database is probably down: do not report it twice per second */
const intervalAfterError = 5000;

/** Runs the release job twice per second, one round at a time. */
export function startReleaseJob(): { stop: () => Promise<void> } {
    let stopped = false;
    let timer: NodeJS.Timeout | undefined;
    let wake: (() => void) | undefined;

    let cleanedUpAt = 0;

    const run = async () => {
        while (!stopped) {
            let wait = interval;
            try {
                await releaseExpired();
                if (Date.now() - cleanedUpAt > cleanUpInterval) {
                    cleanedUpAt = Date.now();
                    await deleteOldCarts();
                }
            } catch (error) {
                wait = intervalAfterError;
                void reportException({
                    error,
                    boundary: 'backend.reservations.release',
                    logger,
                    body: 'Failed to release expired reservations',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }
            if (!stopped) {
                await new Promise<void>((resolve) => {
                    wake = resolve;
                    timer = setTimeout(resolve, wait);
                });
            }
        }
    };
    const running = run();

    return {
        stop: async () => {
            stopped = true;
            clearTimeout(timer);
            wake?.();
            await running;
        },
    };
}
