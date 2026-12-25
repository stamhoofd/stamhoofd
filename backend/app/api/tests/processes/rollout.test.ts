import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import { vi } from 'vitest';
import { SessionService } from '../../src/services/SessionService.js';
import { startPair } from './pair.js';

test('session continuity and logout during rollback and upgrade', async () => {
    const organization = await new OrganizationFactory({}).create();
    const user = await new UserFactory({ organization }).create();
    const token = await SessionService.createSession(user);
    const other = await SessionService.createSession(user);
    const host = organization.getApiHost();
    const read = Request.buildJson('GET', '/user', host);
    const logout = Request.buildJson('DELETE', '/oauth/token', host);
    const expected = { status: 200, body: { id: user.id } };
    const pair = await startPair();
    expect(await pair.a.request(read, token)).toMatchObject(expected);
    expect(await pair.b.request(read, token)).toMatchObject(expected);

    await pair.restart('b', process.env.STAMHOOFD_TEST_PREVIOUS_CHECKOUT);
    expect(await pair.b.request(read, token)).toMatchObject(expected);
    expect((await pair.b.request(logout, token)).status).toBe(200);
    expect((await pair.a.request(read, token)).status).toBe(401);
    expect(await pair.b.request(read, other)).toMatchObject(expected);

    await pair.restart('b');
    expect((await pair.b.request(read, token)).status).toBe(401);
    expect(await pair.b.request(read, other)).toMatchObject(expected);
    expect((await pair.a.request(logout, other)).status).toBe(200);
    expect((await pair.b.request(read, other)).status).toBe(401);
}, 45_000);

test('SIGTERM drains an accepted request while the peer serves the same session', async ({
    onTestFinished,
}) => {
    vi.stubEnv('DB_CONNECTION_LIMIT', '2');
    onTestFinished(() => {
        vi.unstubAllEnvs();
    });
    const organization = await new OrganizationFactory({}).create();
    const user = await new UserFactory({ organization }).create();
    const token = await SessionService.createSession(user);
    const read = Request.buildJson('GET', '/user', organization.getApiHost());
    const expected = { status: 200, body: { id: user.id } };
    const { a, b } = await startPair(new URL('./startup.ts?a=api&b=api&drain=a', import.meta.url));
    const accepted = a.request(read, token);
    const pending = await a.waitFor('before authentication');
    const exit = a.terminate();
    await a.waitFor('stopping');
    expect(await b.request(read, token)).toMatchObject(expected);
    pending.release();
    expect(await accepted).toMatchObject(expected);
    (await a.waitFor('closed')).release();
    expect(await exit).toEqual([0, null]);
    const responses = await Promise.all(Array.from({ length: 12 }, () => b.request(read, token)));
    for (const response of responses) {
        expect(response).toMatchObject(expected);
    }
}, 30_000);

test('three overlapping HTTP replicas and one worker respect their pool budgets', async ({
    onTestFinished,
}) => {
    vi.stubEnv('DB_CONNECTION_LIMIT', '2');
    onTestFinished(() => {
        vi.unstubAllEnvs();
    });
    const organization = await new OrganizationFactory({}).create();
    const user = await new UserFactory({ organization }).create();
    const token = await SessionService.createSession(user);
    const read = Request.buildJson('GET', '/user', organization.getApiHost());
    const old = await startPair(new URL('./startup.ts?a=api&b=api&overlap', import.meta.url));
    const replacement = await startPair(
        new URL('./startup.ts?a=api&b=worker&overlap', import.meta.url),
    );
    const processes = [old.a, old.b, replacement.a, replacement.b];
    for (const child of processes) (await child.waitFor('fill pool')).release();
    const full = await Promise.all(processes.map((child) => child.waitFor('pool full')));
    expect(new Set(full.flatMap((hit) => hit.data)).size).toBe(8);
    for (const hit of full) hit.release();
    await Promise.all(processes.map((child) => child.waitFor('pool drained')));
    (await replacement.b.waitFor('migration')).release();
    await old.a.kill();
    for (const child of [old.b, replacement.a]) {
        expect(await child.request(read, token)).toMatchObject({
            status: 200,
            body: { id: user.id },
        });
    }
}, 60_000);
