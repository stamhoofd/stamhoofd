import { logs } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { RateLimitWindow } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { createHash } from 'node:crypto';

/** Fixed windows aligned to the Unix epoch so every API uses the same boundaries. */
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

    async track(key: string) {
        const now = Date.now();
        const database = Database.instance;
        // A failed operation must not roll back its quota. As in RateLimiter.track, a
        // rejection in a later window still consumes a slot in the earlier windows.
        for (const window of this.windows) {
            const age = now % window.duration;
            const expiresAt = now - age + window.duration;
            const hash = createHash('sha256')
                .update(`${this.scope}:${window.duration}:${key}`)
                .digest();
            // Return the increment in this statement's insertId, even on duplicate keys.
            // The row lock covers both the limit check and the increment.
            const [result] = await database.outsideTransaction(() =>
                database.insert(
                    'INSERT INTO `auth_rate_limits` (`keyHash`, `expiresAt`, `count`) VALUES (?, ?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE `count` = `count` + LAST_INSERT_ID(`count` < ?)',
                    [hash, expiresAt, window.getLimit()],
                ),
            );
            if (result.insertId === 0) {
                window.assertWithinLimit(window.getLimit() + 1, 1, undefined, age);
            }
        }
    }
}
