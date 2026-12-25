import { Database } from '@stamhoofd/node-database';
import { startPair } from './pair.js';

test('username checks share pending and failed usage across API processes', async () => {
    const { a, b } = await startPair(new URL('./login-budget.ts', import.meta.url));
    (await a.waitFor('start')).release();
    const success = await a.waitFor('SUCCESS@quota.invalid');
    (await b.waitFor('start')).release();
    const pending = await b.waitFor('pending');
    expect.soft(pending.data).toEqual({ result: 1, checks: 0 });
    success.release();
    (await a.waitFor('failure@quota.invalid')).release();
    const completed = await a.waitFor('completed');
    expect(completed.data).toEqual({
        success: 'verified',
        failure: 'failed',
        exception: 'exception',
        ip: 3,
    });
    pending.release();
    const settled = await b.waitFor('settled');
    expect.soft(settled.data).toEqual(['failed', 1, 'failed']);

    completed.release();
    const rollover = await a.waitFor('rollover@quota.invalid');
    expect(rollover.data).toBe(0);
    settled.release();
    const next = await b.waitFor('new window');
    expect(next.data).toBe('failed');
    rollover.release();
    const released = await a.waitFor('released');
    expect(released.data).toBe('verified');
    next.release();
    const afterRelease = await b.waitFor('after release');
    expect.soft(afterRelease.data).toEqual({ result: 1, elapsed: 1000 });

    released.release();
    expect((await a.waitFor('interrupted@quota.invalid')).data).toBe(1000);
    await a.kill();
    afterRelease.release();
    const interrupted = await b.waitFor('after crash');
    expect.soft(interrupted.data).toBe(1);
    interrupted.release();
    const second = await b.waitFor('second failure');
    expect.soft(second.data).toEqual(['failed', 'failed']);

    // Rejection in the longer window must roll back any shorter-window increments.
    const usage = async () => {
        const [rows] = await Database.instance.select(
            'SELECT SUM(`count`) AS total FROM `auth_rate_limits`',
            [],
            { nestTables: false },
        );
        return rows[0].total;
    };
    const before = await usage();
    second.release();
    const limited = await b.waitFor('long window');
    expect.soft(limited.data).toEqual([1, 1]);
    expect(await usage()).toBe(before);
    limited.release();
    expect((await b.waitFor('expired')).data).toBe('failed');
}, 30_000);
