import { mock } from 'node:test';
import {
    canSendAuthEmail,
    MAX_AUTH_EMAILS_PER_HOUR,
} from '../../src/helpers/AuthEmailRateLimiter.js';
import { mfaVerificationRateLimiter } from '../../src/helpers/TwoFactorHelper.js';
import type { Scenario } from './pair.js';

async function track(key: string) {
    try {
        await mfaVerificationRateLimiter.track(key);
        return 'allowed';
    } catch (error) {
        if (error.code !== 'rate_limit') {
            throw error;
        }
        return error.meta.retryAfter;
    }
}

/** Coordinate both APIs at fixed times to check shared limits and window resets. */
export function setup({ pause, side }: Scenario) {
    const key = 'quota@example.com';
    void pause('start accounting').then(async () => {
        mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) });
        const [short, long] = mfaVerificationRateLimiter.windows;
        short.duration = 1000;
        short.limit.set('', 1);
        long.duration = 3000;
        long.limit.set('', 2);

        const emails: boolean[] = [];
        const count = side === 'a' ? MAX_AUTH_EMAILS_PER_HOUR : 1;
        for (let i = 0; i < count; i++) {
            emails.push(await canSendAuthEmail(side === 'a' ? key.toUpperCase() : key));
        }
        await pause('accounted', { emails, user: await track(key) });
        const race = await track(`other-${key}`);
        await pause('race result', race);
        if (side === 'b') {
            mock.timers.tick(1001);
            const next = await track(key);
            mock.timers.tick(1001);
            const limited = await track(key);
            mock.timers.tick(1001);
            await pause('reset', [next, limited, await track(key)]);
        }
    });
}
