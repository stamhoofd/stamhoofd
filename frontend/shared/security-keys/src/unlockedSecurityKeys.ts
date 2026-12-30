import type { UnlockedPrivateKey } from '@stamhoofd/encryption';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { markRaw, shallowReactive, toRaw } from 'vue';

type Entry = {
    privateKey: UnlockedPrivateKey;
    userId: string;
    organizationId: string | null;
};

/**
 * The private key that was unlocked in a session, at most one per session. Kept in memory only, so
 * it is gone after a reload: the user touches a security key once per page load,
 * and can then open every item of that session.
 *
 * Keyed by the session, so switching to another organization (another session) never reuses it.
 * Shallow, because a reactive proxy of an `UnlockedPrivateKey` cannot decrypt.
 */
const unlocked = shallowReactive(new WeakMap<SessionContext, Entry>());

function getUserId(context: SessionContext) {
    return context.hasToken() ? (context.user?.id ?? null) : null;
}

/**
 * Changes when another user signs in, the user logs out or the session switches to another organization.
 */
export function getUnlockScope(context: SessionContext): string {
    return JSON.stringify([getUserId(context), context.organization?.id ?? null]);
}

/**
 * The unlocked private key of the session, or null. Reactive.
 */
export function getUnlockedSecurityKey(context: SessionContext): UnlockedPrivateKey | null {
    const entry = unlocked.get(toRaw(context));
    if (!entry) {
        return null;
    }
    // Also checked here in case the session changed without calling its listeners
    if (getUserId(context) !== entry.userId || (context.organization?.id ?? null) !== entry.organizationId) {
        return null;
    }
    return entry.privateKey;
}

/**
 * Keep an unlocked private key for the rest of the page load, until the user logs out, another user
 * logs in or `lockSecurityKey` is called.
 */
export function setUnlockedSecurityKey(context: SessionContext, privateKey: UnlockedPrivateKey) {
    const session = toRaw(context);
    const userId = getUserId(session);
    if (!userId) {
        throw new Error('Cannot keep an unlocked security key without a signed in user');
    }
    lockSecurityKey(session);

    const entry: Entry = markRaw({ privateKey: markRaw(privateKey), userId, organizationId: session.organization?.id ?? null });
    unlocked.set(session, entry);
    session.addListener(entry, (changed) => {
        if ((changed === 'token' || changed === 'user') && getUserId(session) !== userId) {
            lockSecurityKey(session);
        }
    });
}

/**
 * Forget the unlocked private key of the session. Opening encrypted data then needs a new touch.
 */
export function lockSecurityKey(context: SessionContext) {
    const session = toRaw(context);
    const entry = unlocked.get(session);
    if (!entry) {
        return;
    }
    unlocked.delete(session);
    session.removeListener(entry);
}
