import type { UnlockedPrivateKey } from '@stamhoofd/encryption';
import { useRequestOwner } from '@stamhoofd/frontend-application/useRequestOwner.ts';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { useContext } from '@stamhoofd/frontend-session/useContext.ts';
import { computed, ref, toRaw } from 'vue';

import { getUnlockedSecurityKey, getUnlockScope, lockSecurityKey, setUnlockedSecurityKey } from './unlockedSecurityKeys.ts';
import { unlockSecurityKey } from './unlockSecurityKey.ts';

/**
 * A touch that is in progress, so several items that ask at the same time share one touch.
 */
const pending = new WeakMap<SessionContext, Promise<UnlockedPrivateKey | null>>();

/**
 * The unlocked private key of the session, or the touch that is in progress, or a new touch. Keeps
 * the key for the rest of the page load (see `setUnlockedSecurityKey`).
 *
 * @returns null when the user cancelled in the browser, or the session changed during the touch
 */
export async function ensureSecurityKeyUnlocked(context: SessionContext, owner: object): Promise<UnlockedPrivateKey | null> {
    const existing = getUnlockedSecurityKey(context);
    if (existing) {
        return existing;
    }
    const session = toRaw(context);
    let promise = pending.get(session);
    if (!promise) {
        promise = (async () => {
            try {
                const scope = getUnlockScope(session);
                const privateKey = await unlockSecurityKey({ context: session, owner });
                if (getUnlockScope(session) !== scope) {
                    // Somebody else may be signed in by now, and this key was not unlocked by them
                    return null;
                }
                if (privateKey) {
                    setUnlockedSecurityKey(session, privateKey);
                }
                return privateKey;
            } finally {
                pending.delete(session);
            }
        })();
        pending.set(session, promise);
    }
    return await promise;
}

/**
 * Open encrypted data in a view: `privateKey` is the unlocked key of the session (reactive), and
 * `unlock()` asks a touch when there is none yet. Call `unlock()` from a click: Safari only allows
 * the touch after a user action.
 */
export function useSecurityKeyUnlock() {
    const context = useContext();
    const owner = useRequestOwner();
    const privateKey = computed(() => getUnlockedSecurityKey(context.value));

    /**
     * `cancelled` after the user cancelled the last touch.
     */
    const state = ref<'idle' | 'waiting' | 'cancelled'>('idle');

    async function unlock(): Promise<UnlockedPrivateKey | null> {
        state.value = 'waiting';
        try {
            const result = await ensureSecurityKeyUnlocked(context.value, owner);
            state.value = result ? 'idle' : 'cancelled';
            return result;
        } catch (error) {
            state.value = 'idle';
            throw error;
        }
    }

    function lock() {
        lockSecurityKey(context.value);
    }

    return { privateKey, state, unlock, lock };
}
