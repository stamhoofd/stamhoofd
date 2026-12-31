import { logs } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { RateLimitWindow } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { createHash } from 'node:crypto';

/**
 * Share authentication quotas across APIs through MySQL. Each scope has separate
 * counters per key and window duration. Windows start at multiples of their
 * duration in milliseconds since the Unix epoch.
 */
export class AuthRateLimiter {
    readonly windows: RateLimitWindow[];
    private readonly scope: string;

    constructor(options: { scope: string; limits: { duration: number; limit: number }[] }) {
        this.scope = options.scope;
        this.windows = options.limits.map((limit) => new RateLimitWindow(limit));
    }

    /** Skip the email without changing the caller's response, even if accounting fails. */
    async canSend(key: string) {
        try {
            await this.track(key);
            return true;
        } catch (error) {
            if (!(error instanceof SimpleError && error.code === 'rate_limit')) {
                void reportException({
                    error,
                    boundary: 'backend.auth.email_quota',
                    logger: logs.getLogger('@stamhoofd/backend'),
                    body: 'Could not account for an authentication email',
                });
            }
            return false;
        }
    }

    /**
     * Count an attempt independently of the caller's transaction.
     * A rejection in a later window still consumes a slot in earlier windows.
     */
    async track(key: string) {
        await Database.instance.outsideTransaction(() => this.increment(key));
    }

    /**
     * Reserve quota before running `check` so concurrent checks count toward the limit.
     * Returning `undefined` records a failure. Other results and thrown errors release
     * the reservation. If the process exits mid-check, the reservation expires with its window.
     */
    async verify<T>(key: string, check: () => Promise<T | undefined>): Promise<T | undefined> {
        const database = Database.instance;
        const buckets = await database.beginTransaction(() => this.increment(key));
        let failed = false;
        try {
            const result = await check();
            failed = result === undefined;
            return result;
        } finally {
            if (!failed) {
                // Verification may have crossed a window boundary. Release only the original rows.
                await database.beginTransaction(async () => {
                    for (const { hash, expiresAt } of buckets) {
                        await database.update(
                            'UPDATE `auth_rate_limits` SET `count` = `count` - 1 WHERE `keyHash` = ? AND `expiresAt` = ? AND `count` > 0',
                            [hash, expiresAt],
                        );
                    }
                });
            }
        }
    }

    private async increment(key: string) {
        const now = Date.now();
        const buckets: { hash: Buffer; expiresAt: number }[] = [];
        for (const window of this.windows) {
            const age = now % window.duration;
            const expiresAt = now - age + window.duration;
            const hash = createHash('sha256')
                .update(`${this.scope}:${window.duration}:${key}`)
                .digest();
            // Return the increment in this statement's insertId, even on duplicate keys.
            // The row lock covers both the limit check and the increment.
            const [result] = await Database.instance.insert(
                'INSERT INTO `auth_rate_limits` (`keyHash`, `expiresAt`, `count`) VALUES (?, ?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE `count` = `count` + LAST_INSERT_ID(`count` < ?)',
                [hash, expiresAt, window.getLimit()],
            );
            if (result.insertId === 0) {
                window.assertWithinLimit(window.getLimit() + 1, 1, undefined, age);
            }
            buckets.push({ hash, expiresAt });
        }
        return buckets;
    }
}
