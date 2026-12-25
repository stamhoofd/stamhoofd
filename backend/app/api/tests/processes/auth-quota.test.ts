import { MAX_AUTH_EMAILS_PER_HOUR } from '../../src/helpers/AuthEmailRateLimiter.js';
import { startPair } from './pair.js';

test('authentication quotas span API processes', async () => {
    const { a, b } = await startPair(new URL('./auth-quota.ts', import.meta.url));
    (await a.waitFor('start accounting')).release();
    const first = await a.waitFor('accounted');
    expect(first.data).toEqual({
        emails: Array(MAX_AUTH_EMAILS_PER_HOUR).fill(true),
        user: 'allowed',
    });
    (await b.waitFor('start accounting')).release();
    const second = await b.waitFor('accounted');
    expect(second.data).toEqual({ emails: [false], user: 1 });

    first.release();
    second.release();
    const results = await Promise.all([a.waitFor('race result'), b.waitFor('race result')]);
    expect(results.map((result) => result.data)).toEqual(expect.arrayContaining(['allowed', 1]));
    results[1].release();
    expect((await b.waitFor('reset')).data).toEqual(['allowed', 1, 'allowed']);
}, 30_000);
