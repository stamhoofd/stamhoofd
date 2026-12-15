import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { reportException } from '@stamhoofd/common-errors';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { savePlatformToStorage } from '@stamhoofd/frontend-session/loadPlatform';
import { Platform } from '@stamhoofd/structures';
import { logger } from '../logger';
import { useContext } from './useContext';

/**
 * Patch the platform, and keep the platform of the context (and its local storage cache) in sync
 * with the response.
 */
export function usePatchPlatform() {
    const context = useContext();
    const owner = useRequestOwner();

    return async function patch(patch: AutoEncoderPatchType<Platform>, options: { shouldRetry?: boolean } = {}) {
        const response = await context.value.authenticatedServer.request({
            method: 'PATCH',
            path: '/platform',
            body: patch,
            decoder: Platform as Decoder<Platform>,
            shouldRetry: options.shouldRetry ?? false,
            owner,
        });

        context.value.updatePlatform(response.data);

        // Save platform in localstorage
        savePlatformToStorage(context.value.platform).catch((e) => {
            void reportException({ error: e, boundary: 'browser.platform.save_cache', logger });
            console.error(e);
        });
    };
}
