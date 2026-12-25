import { LoginProviderType, SessionClientType } from '@stamhoofd/structures';
import { randomUUID } from 'node:crypto';
import { afterEach, vi } from 'vitest';
import { SSOHandoff } from './SSOHandoff.js';

afterEach(() => {
    vi.useRealTimers();
});

test('parallel browser sign-ins remain independent of each other and of linking tokens', async () => {
    const first = randomUUID();
    const second = randomUUID();
    const session = {
        userId: randomUUID(),
        expires: new Date(Date.now() + 60_000),
        code_verifier: 'verifier',
        state: 'first',
        nonce: 'nonce',
        redirectUri: 'https://organization.example',
        spaState: 'client-state',
        providerType: LoginProviderType.SSO,
        clientType: SessionClientType.Browser,
    };
    await SSOHandoff.store(first, session);
    await SSOHandoff.store(second, { ...session, state: 'second' });
    const link = { userId: session.userId, accessToken: 'session-token' };
    await SSOHandoff.store(first, link);

    expect(await SSOHandoff.getSession(first)).toEqual(session);
    expect(await SSOHandoff.consumeAuthToken(first)).toEqual(link);
    expect(await SSOHandoff.consumeAuthToken(first)).toBeNull();
    expect(await SSOHandoff.getSession(first)).toEqual(session);
    expect((await SSOHandoff.getSession(second))?.state).toBe('second');

    vi.setSystemTime(session.expires.getTime() + 1);
    expect(await SSOHandoff.getSession(first)).toBeNull();
});
