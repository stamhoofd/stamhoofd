import { logs } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { AsyncLocalStorage } from 'node:async_hooks';

const logger = logs.getLogger('@stamhoofd/backend');

type AfterUnlockWork = {
    handlers: (() => Promise<void>)[];
    unlocked: boolean;
};

const storage = new AsyncLocalStorage<AfterUnlockWork>();

async function runAndReport(handler: () => Promise<void>) {
    try {
        await handler();
    } catch (error) {
        void reportException({
            error,
            boundary: 'backend.balance_item.after_unlock',
            logger,
            body: 'Failed to run work after releasing the balance item locks',
        });
    }
}

/**
 * Runs the handler while the caller holds the locks of BalanceItemService.runLocked, or right away
 * when it holds none. Use it for work that doesn't need the locks: an organization handles its
 * payments one by one while they are held.
 *
 * Errors are reported and never thrown: the changes made while holding the locks are already saved.
 */
export async function runAfterUnlock(handler: () => Promise<void>): Promise<void> {
    const work = storage.getStore();
    if (work && !work.unlocked) {
        // Keeps the context of the caller, such as the source of audit logs
        work.handlers.push(AsyncLocalStorage.bind(handler));
        return;
    }
    await runAndReport(handler);
}

/**
 * Runs work that takes and releases locks, then waits for everything it passed to runAfterUnlock.
 * When locks are nested, that work waits until the outermost ones are released.
 */
export async function withAfterUnlock<T>(runLocked: () => Promise<T>): Promise<T> {
    const outer = storage.getStore();
    if (outer && !outer.unlocked) {
        return await runLocked();
    }

    const work: AfterUnlockWork = { handlers: [], unlocked: false };
    try {
        return await storage.run(work, runLocked);
    } finally {
        // Also after an error: what was saved before it isn't rolled back, so it still needs its effects
        work.unlocked = true;
        for (const handler of work.handlers) {
            await runAndReport(handler);
        }
    }
}
