import { AsyncLocalStorage } from 'node:async_hooks';
import { Email } from '@stamhoofd/email';
import type { Organization } from '@stamhoofd/models';
import { EmailTemplateFactory, Member, Platform } from '@stamhoofd/models';
import { DatabaseInstance } from '@stamhoofd/node-database';
import { QueueHandler } from '@stamhoofd/queues';
import { EmailTemplateType } from '@stamhoofd/structures';
import { ThrottledQueue } from '../../src/helpers/ThrottledQueue.js';
import { BalanceItemService } from '../../src/services/BalanceItemService.js';
import { WebshopCrowdfundingService } from '../../src/services/WebshopCrowdfundingService.js';

/*
 * Query snapshots guard the performance of busy moments, such as a registration opening or a
 * ticket sale, where many requests for the same organization arrive at once. Load tests measure
 * that, but timings are too noisy for CI. A query snapshot test checks the queries of one request
 * instead:
 *
 * - The snapshot lists every query, so each change to them gets reviewed. Review the diff, then
 *   update the snapshot (remove it and run the test again).
 * - Queries marked "shared" run in a queue that all these requests share (for example the
 *   organization lock of BalanceItemService.runLocked, or a flush of the balance updates), so they
 *   run one request at a time. Each query added there lowers the number of requests per second
 *   the whole server can handle. Tests also give their number a budget: only raise it when the
 *   extra queries are needed, and keep queries out of shared queues where possible.
 */

const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const methods = ['select', 'insert', 'update', 'delete', 'statement'] as const;

export type QuerySnapshotOptions = {
    /**
     * Ids of the objects that all requests share, by name (e.g. the organization). A queue whose
     * ID contains no other ids or values is shared.
     */
    sharedIds: Record<string, string>;

    /**
     * Other values of a request that differ in every run, by name (e.g. email addresses)
     */
    values?: Record<string, string[]>;
};

export type RecordedQueries = {
    /**
     * Each query once, with its count and the queue it ran in. Sorted, because work that runs in
     * parallel (in queues or in the background) can run in another order each time.
     */
    snapshot: string[];

    /**
     * The number of queries that ran in a shared queue
     */
    sharedQueries: number;
};

/**
 * Pins the data that changes which queries run, and returns a function that restores the platform:
 * - Other test files leave platform-wide data in the database. Without membership types, updating
 *   memberships doesn't loop over every open period that other test files created.
 * - The organization has a template for every email, so the emails are sent and their queries are
 *   part of the snapshot.
 */
export async function pinPlatformData(organization: Organization) {
    const platform = await Platform.getForEditing();
    const membershipTypes = platform.config.membershipTypes;
    platform.config.membershipTypes = [];
    await platform.save();

    for (const type of Object.values(EmailTemplateType)) {
        await new EmailTemplateFactory({ organization, type }).create();
    }

    return async () => {
        const edited = await Platform.getForEditing();
        edited.config.membershipTypes = membershipTypes;
        await edited.save();
    };
}

/**
 * Runs the request and waits for the work it starts in the background, without recording queries
 */
export async function runWithBackgroundWork(run: () => Promise<unknown>) {
    await recordQueries(run, { sharedIds: {} });
}

/**
 * Runs the request and the work it starts in the background, and returns the queries they ran.
 * Run the same kind of request once before, so the caches are filled.
 */
export async function recordQueries(
    run: () => Promise<unknown>,
    options: QuerySnapshotOptions,
): Promise<RecordedQueries> {
    const normalize = (text: string) => {
        let normalized = text;
        for (const [name, id] of Object.entries(options.sharedIds)) {
            normalized = normalized.replaceAll(id, `<${name}>`);
        }
        for (const [name, values] of Object.entries(options.values ?? {})) {
            for (const value of values) {
                normalized = normalized.replaceAll(value, `<${name}>`);
            }
        }
        return normalized.replace(uuid, '<id>').replace(/\s+/g, ' ').trim();
    };
    const perRequest = ['<id>', ...Object.keys(options.values ?? {}).map((name) => `<${name}>`)];
    const isSharedQueue = (queue: string) => {
        const normalized = normalize(queue);
        return !perRequest.some((placeholder) => normalized.includes(placeholder));
    };

    // A flush of a throttled queue (such as the balance updates) handles the items of all requests
    // of the organization one after another
    const inThrottledQueue = new AsyncLocalStorage<true>();
    const throttledQueue = ThrottledQueue.prototype as unknown as {
        process: (items: unknown[]) => Promise<void>;
    };
    const processItems = throttledQueue.process;
    const spies: { mockRestore: () => void }[] = [
        vi.spyOn(throttledQueue, 'process').mockImplementation(function (
            this: ThrottledQueue<unknown>,
            items,
        ) {
            return inThrottledQueue.run(true, () => processItems.call(this, items));
        }),
    ];

    // Not awaited by its callers, and not in a queue. Its queries get their own label: they can still
    // run inside the queue of the caller, or already after it, depending on timing.
    const notAwaited = new AsyncLocalStorage<true>();
    const lastRegisteredUpdates: Promise<void>[] = [];
    const tryUpdateLastRegisteredAt = Member.prototype.tryUpdateLastRegisteredAt;
    spies.push(
        vi.spyOn(Member.prototype, 'tryUpdateLastRegisteredAt').mockImplementation(function (
            this: Member,
            registration,
        ) {
            const update: Promise<void> = notAwaited.run(true, () =>
                tryUpdateLastRegisteredAt.call(this, registration),
            );
            lastRegisteredUpdates.push(update);
            return update;
        }),
    );

    const queries: string[] = [];
    let sharedQueries = 0;
    for (const method of methods) {
        const original = DatabaseInstance.prototype[method] as (
            ...args: unknown[]
        ) => Promise<unknown>;
        spies.push(
            vi.spyOn(DatabaseInstance.prototype, method).mockImplementation(async function (
                this: DatabaseInstance,
                ...args: unknown[]
            ) {
                const queues = QueueHandler.currentQueues().map(({ queue, id }) =>
                    id === undefined ? queue : `${queue}/${id}`,
                );
                const sharedQueue = notAwaited.getStore()
                    ? undefined
                    : (queues.find(isSharedQueue) ??
                      (inThrottledQueue.getStore() ? 'throttled queue' : undefined));
                if (sharedQueue) {
                    sharedQueries++;
                }
                const context = notAwaited.getStore()
                    ? 'not awaited'
                    : sharedQueue
                      ? 'shared ' + sharedQueue
                      : (queues.at(-1) ?? 'no queue');
                queries.push(normalize(context) + ' | ' + normalize(String(args[0])));
                return await original.apply(this, args);
            }),
        );
    }

    try {
        await run();
    } finally {
        try {
            // The work that runs in the background after the response. It can start more work, so
            // repeat until a round runs no queries.
            let previous: number | undefined;
            while (previous !== queries.length) {
                previous = queries.length;
                await BalanceItemService.flushAll();
                await WebshopCrowdfundingService.flush();
                await QueueHandler.awaitAll();
                await Email.wait();
                await Promise.allSettled(lastRegisteredUpdates);
            }
        } finally {
            for (const spy of spies) {
                spy.mockRestore();
            }
        }
    }

    const counts = new Map<string, number>();
    for (const query of queries) {
        counts.set(query, (counts.get(query) ?? 0) + 1);
    }
    const snapshot = [...counts.keys()].sort().map((query) => `${counts.get(query)}× ${query}`);

    return { snapshot, sharedQueries };
}
