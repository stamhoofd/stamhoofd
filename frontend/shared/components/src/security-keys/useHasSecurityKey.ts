import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { Request } from '@stamhoofd/common-networking';
import { hasActiveSecurityKey } from '@stamhoofd/frontend-security-keys/hasActiveSecurityKey.ts';
import type { EncryptionKey } from '@stamhoofd/structures';
import { onMounted, ref } from 'vue';

import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { reportBrowserException } from '#errors/reportCaughtException';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';

/**
 * Whether the organization in scope, or the platform, has an active security key: without one nothing can be
 * encrypted. Null until it is known, and when it could not be asked: the server refuses what needs a key anyway.
 */
export function useHasSecurityKey() {
    const context = useContext();
    const owner = useRequestOwner();
    const present = usePresent();
    const hasSecurityKey = ref<boolean | null>(null);

    onMounted(async () => {
        try {
            hasSecurityKey.value = await hasActiveSecurityKey({ context: context.value, owner });
        } catch (error) {
            if (!Request.isAbortError(error)) {
                reportBrowserException('browser.components.has_security_key', error);
            }
        }
    });

    async function addSecurityKey(onAdded?: () => void) {
        await present({
            components: [
                new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('./AddSecurityKeyView.vue'), {
                        onAdded: (key: EncryptionKey) => {
                            if (key.isPending) {
                                return;
                            }
                            hasSecurityKey.value = true;
                            onAdded?.();
                        },
                    }),
                }),
            ],
            modalDisplayStyle: 'sheet',
        });
    }

    return { hasSecurityKey, addSecurityKey };
}
