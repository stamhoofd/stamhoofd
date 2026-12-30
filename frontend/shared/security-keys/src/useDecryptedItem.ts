import type { Bytes } from '@stamhoofd/encryption';
import type { EncryptedItemKeys } from '@stamhoofd/structures';
import type { MaybeRefOrGetter } from 'vue';
import { shallowRef, toValue, watch } from 'vue';

import { decryptEncryptedItem } from './decryptEncryptedItem.ts';
import { useSecurityKeyUnlock } from './useSecurityKeyUnlock.ts';

/**
 * The decrypted bytes of an item, null while they are not available. Opens on its own when the
 * security key of the session is already unlocked. Otherwise call `unlock()` from a click, or show
 * `SecurityKeyUnlockPrompt`.
 */
export function useDecryptedItem(input: MaybeRefOrGetter<{ item: EncryptedItemKeys; ciphertext: Bytes } | null>) {
    const { privateKey, state, unlock } = useSecurityKeyUnlock();
    const data = shallowRef<Uint8Array<ArrayBuffer> | null>(null);
    const error = shallowRef<unknown>(null);

    watch([() => toValue(input), privateKey], async ([input, privateKey], _, onCleanup) => {
        let outdated = false;
        onCleanup(() => {
            outdated = true;
        });
        data.value = null;
        error.value = null;
        if (!input || !privateKey) {
            return;
        }
        try {
            const decrypted = await decryptEncryptedItem({ ...input, privateKey });
            if (!outdated) {
                data.value = decrypted;
            }
        } catch (e) {
            if (!outdated) {
                error.value = e;
            }
        }
    }, { immediate: true });

    return { data, error, state, unlock };
}
