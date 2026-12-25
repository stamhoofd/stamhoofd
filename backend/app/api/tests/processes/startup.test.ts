import { startPair } from './pair.js';

const work = ['users', 'members', 'recovery', 'crons', 'seeds'];
const api = { listening: true, work: [] };
const worker = { listening: false, work };

test('two HTTP replicas leave startup work to the worker without traffic', async () => {
    const { a, b } = await startPair(new URL('./startup.ts?a=api&b=api', import.meta.url));
    expect([(await a.waitFor('started')).data, (await b.waitFor('started')).data]).toEqual([
        api,
        api,
    ]);
}, 30_000);

test('a worker starts without HTTP, drains seeds on SIGTERM and can be replaced', async () => {
    const pair = await startPair(new URL('./startup.ts?a=api&b=worker', import.meta.url));
    expect((await pair.a.waitFor('started')).data).toEqual(api);
    expect((await pair.b.waitFor('started')).data).toEqual(worker);
    const migration = await pair.b.waitFor('migration');
    const exit = pair.b.terminate();
    await pair.b.waitFor('stopping');
    migration.release();
    const closed = await pair.b.waitFor('closed');
    expect(closed.data).toEqual({ seeded: true });
    closed.release();
    expect(await exit).toEqual([0, null]);
    await pair.restart('b');
    expect((await pair.b.waitFor('started')).data).toEqual(worker);
}, 30_000);

test('failed seeds stay gated and the default still starts both roles', async () => {
    const { a, b } = await startPair(new URL('./startup.ts?b=worker&fail=b', import.meta.url));
    expect((await a.waitFor('started')).data).toEqual({ listening: true, work });
    expect((await b.waitFor('started')).data).toEqual(worker);
    (await b.waitFor('migration')).release();
    expect((await b.waitFor('closed')).data).toEqual({ seeded: false });
}, 30_000);
