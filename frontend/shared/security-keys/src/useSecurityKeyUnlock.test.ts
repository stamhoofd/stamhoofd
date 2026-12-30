import { beforeEach, expect, test, vi } from 'vitest';
import { answerAsSecurityKey, createTestSecurityKey, createTestSession } from '../tests/securityKeys.ts';
import { getUnlockedSecurityKey, lockSecurityKey } from './unlockedSecurityKeys.ts';
import { ensureSecurityKeyUnlocked } from './useSecurityKeyUnlock.ts';

type TestSession = ReturnType<typeof createTestSession>['session'];

const authenticate = vi.hoisted(() => vi.fn());
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: vi.fn(), startAuthentication: authenticate }));
vi.mock('@stamhoofd/frontend-application/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: () => null }));

beforeEach(() => {
    authenticate.mockReset();
});

async function setup() {
    const test = createTestSession();
    const key = await createTestSecurityKey({ organizationId: test.context.organization!.id });
    test.authenticatedServer.request.mockResolvedValue({ data: [key.unlockData] });
    authenticate.mockImplementation(answerAsSecurityKey(key).answer);
    return { ...test, key };
}

test('one touch opens several items, also when they ask at the same time', async () => {
    const { context, key } = await setup();
    const [first, second] = await Promise.all([ensureSecurityKeyUnlocked(context, {}), ensureSecurityKeyUnlocked(context, {})]);
    const third = await ensureSecurityKeyUnlocked(context, {});

    expect(authenticate).toHaveBeenCalledOnce();
    expect(first?.keyId).toBe(key.id);
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(getUnlockedSecurityKey(context)).toBe(first);
});

test('keeps nothing when the user cancels, and asks again next time', async () => {
    const { context } = await setup();
    authenticate.mockRejectedValueOnce(new DOMException('Cancelled', 'NotAllowedError'));
    await expect(ensureSecurityKeyUnlocked(context, {})).resolves.toBeNull();
    expect(getUnlockedSecurityKey(context)).toBeNull();

    await expect(ensureSecurityKeyUnlocked(context, {})).resolves.not.toBeNull();
    expect(authenticate).toHaveBeenCalledTimes(2);
});

test('forgets the key on logout', async () => {
    const { context, session, listeners } = await setup();
    await ensureSecurityKeyUnlocked(context, {});
    session.logout();
    expect(getUnlockedSecurityKey(context)).toBeNull();
    expect(listeners.size).toBe(0);
});

test('forgets the key when another user signs in', async () => {
    const { context, session } = await setup();
    await ensureSecurityKeyUnlocked(context, {});
    session.user = { id: crypto.randomUUID() };
    session.callListeners('user');
    expect(getUnlockedSecurityKey(context)).toBeNull();
});

test('keeps the key when the token is refreshed', async () => {
    const { context, session } = await setup();
    const privateKey = await ensureSecurityKeyUnlocked(context, {});
    session.callListeners('token');
    expect(getUnlockedSecurityKey(context)).toBe(privateKey);
});

test('does not share the key with the session of another organization', async () => {
    const { context } = await setup();
    await ensureSecurityKeyUnlocked(context, {});
    const other = createTestSession({ userId: context.user!.id });
    expect(getUnlockedSecurityKey(other.context)).toBeNull();
});

test('does not use the key after the organization of the session changed', async () => {
    const { context, session } = await setup();
    await ensureSecurityKeyUnlocked(context, {});
    session.organization = { id: crypto.randomUUID() };
    expect(getUnlockedSecurityKey(context)).toBeNull();
});

test('locks on request', async () => {
    const { context, listeners } = await setup();
    await ensureSecurityKeyUnlocked(context, {});
    lockSecurityKey(context);
    expect(getUnlockedSecurityKey(context)).toBeNull();
    expect(listeners.size).toBe(0);
});

test.each([
    ['another user signs in', (session: TestSession) => {
        session.user = { id: crypto.randomUUID() };
        session.callListeners('user');
    }],
    ['the user logs out', (session: TestSession) => session.logout()],
    ['the organization changes', (session: TestSession) => {
        session.organization = { id: crypto.randomUUID() };
    }],
])('does not keep or return the key when %s during the touch', async (_, change) => {
    const { context, session, listeners, key } = await setup();
    const { answer } = answerAsSecurityKey(key);
    authenticate.mockImplementation((options) => {
        change(session);
        return answer(options);
    });

    await expect(ensureSecurityKeyUnlocked(context, {})).resolves.toBeNull();
    expect(getUnlockedSecurityKey(context)).toBeNull();
    expect(listeners.size).toBe(0);
});
