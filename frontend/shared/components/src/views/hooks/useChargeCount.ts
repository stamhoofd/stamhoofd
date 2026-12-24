import { reportBrowserException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { Server } from '@stamhoofd/common-networking';
import { Request } from '@stamhoofd/common-networking';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { CountFilteredRequest } from '@stamhoofd/structures';
import { CountResponse } from '@stamhoofd/structures';
import { ref } from 'vue';

/**
 * @param getServer returns the server that will charge. The organization that charges can limit which rows are included.
 */
export function useChargeCount(path: string, selection: CountFilteredRequest, getServer: () => Server) {
    const owner = useRequestOwner();
    const count = ref<number | null>(null);
    const failed = ref(false);
    let latestLoad = 0;

    async function loadCount() {
        const load = ++latestLoad;
        Request.cancelAll(owner);
        count.value = null;
        failed.value = false;

        try {
            const response = await getServer().request({
                // A selection can contain more IDs than fit in a URL
                method: 'POST',
                path,
                body: selection,
                decoder: CountResponse as Decoder<CountResponse>,
                shouldRetry: false,
                timeout: 30 * 1000,
                owner,
            });

            if (load === latestLoad) {
                count.value = response.data.count;
            }
        } catch (error) {
            // A cancelled request can also fail with another error, such as an expired token
            if (load !== latestLoad || Request.isAbortError(error)) {
                return;
            }
            reportBrowserException('browser.components.use_charge_count', error);
            console.error(error);
            failed.value = true;
        }
    }

    return {
        count,
        failed,
        loadCount,
    };
}
