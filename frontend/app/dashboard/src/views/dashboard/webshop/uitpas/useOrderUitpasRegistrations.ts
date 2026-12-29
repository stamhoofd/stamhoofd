import { Request } from '@stamhoofd/common-networking';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useGlobalEventListener } from '@stamhoofd/components/hooks/useGlobalEventListener.ts';
import { fetchAll } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import type { PrivateOrder } from '@stamhoofd/structures';
import { LimitedFilteredRequest } from '@stamhoofd/structures';
import type { UitpasRegistration } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import type { Ref } from 'vue';
import { ref, shallowRef, watch } from 'vue';
import { uitpasRegistrationsChangedEvent } from './useUitpasRegistrationActions';
import { useUitpasRegistrationsObjectFetcher } from './useUitpasRegistrationsObjectFetcher';

/**
 * The UiTPAS registrations of an order. Loads them again when they or the order change.
 *
 * @param order Null as long as the order can't be shown
 */
export function useOrderUitpasRegistrations(webshopId: string, order: Ref<PrivateOrder | null>) {
    const objectFetcher = useUitpasRegistrationsObjectFetcher(webshopId);
    const registrations = shallowRef<UitpasRegistration[]>([]);
    const loadingFailed = ref(false);
    let requests = 0;

    async function reload() {
        const request = ++requests;
        const orderId = order.value?.id;
        try {
            const results = orderId ? await fetchAll(new LimitedFilteredRequest({ filter: { orderId }, limit: 100 }), objectFetcher) : [];
            if (request === requests) {
                registrations.value = results;
                loadingFailed.value = false;
            }
        } catch (e) {
            if (request !== requests || Request.isAbortError(e)) {
                return;
            }
            // The previous status can be outdated
            registrations.value = [];
            loadingFailed.value = true;
            reportCaughtException('browser.dashboard.order_uitpas_registrations')(e);
        }
    }

    // The status can change without updatedAt when refreshing the order failed
    watch(() => [order.value?.id, order.value?.status, order.value?.updatedAt.getTime()], async (current, previous) => {
        if (current[0] !== previous?.[0]) {
            registrations.value = [];
            loadingFailed.value = false;
        }
        await reload();
    }, { immediate: true });
    useGlobalEventListener(uitpasRegistrationsChangedEvent, reload);

    return { registrations, loadingFailed, reload };
}
