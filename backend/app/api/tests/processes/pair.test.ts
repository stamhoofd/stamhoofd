import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import { SessionService } from '../../src/services/SessionService.js';
import { startPair } from './pair.js';

test('a session works on either API and survives a process restart', async () => {
    const organization = await new OrganizationFactory({}).create();
    const user = await new UserFactory({ organization }).create();
    const token = await SessionService.createSession(user);
    const request = Request.buildJson('GET', '/user', organization.getApiHost());
    const pair = await startPair(new URL('./session.ts', import.meta.url));
    const pid = pair.a.pid;
    expect(pid).not.toBe(pair.b.pid);
    expect(pid).not.toBe(process.pid);
    const expected = { status: 200, body: { id: user.id } };
    const first = pair.a.request(request, token);
    const paused = await pair.a.waitFor('before authentication');
    expect(paused.data).toBe(1);
    expect(await pair.b.request(request, token)).toMatchObject(expected);
    paused.release();
    expect(await first).toMatchObject(expected);

    const interrupted = expect(pair.a.request(request, token)).rejects.toThrow();
    expect((await pair.a.waitFor('before authentication')).data).toBe(2);
    await pair.a.kill();
    await interrupted;
    await expect(pair.a.waitFor('pending')).rejects.toThrow(`API a (${pid}) exited`);
    expect(await pair.b.request(request, token)).toMatchObject(expected);
    await pair.restart('a');
    expect(pair.a.pid).not.toBe(pid);
    const retried = pair.a.request(request, token);
    const restarted = await pair.a.waitFor('before authentication');
    expect(restarted.data).toBe(1);
    restarted.release();
    expect(await retried).toMatchObject(expected);
    await expect(pair.b.waitFor('missing', 50)).rejects.toThrow(
        `API b (${pair.b.pid}) timeout waiting for missing`,
    );
}, 30_000);
