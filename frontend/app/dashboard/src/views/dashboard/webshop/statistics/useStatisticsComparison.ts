import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { PrivateOrderWithTickets, PrivateWebshop, WebshopPreview } from '@stamhoofd/structures';
import { Sorter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { isSyncCancelled } from '../repositories/syncProgress';
import { WebshopManager } from '../WebshopManager';
import { loadStatisticsOrders } from './loadStatisticsOrders';

/** The other webshops whose statistics the user can open, with the newest first. Scanning tickets is not enough for that. */
export function useComparableWebshops(webshopId: string) {
    const context = useContext();
    const organization = useOrganization();
    return computed(() => (organization.value?.webshops ?? [])
        .filter(webshop => webshop.id !== webshopId && context.value.auth.canAccessWebshop(webshop, PermissionLevel.Read, false))
        .sort((a, b) => Sorter.byDateValue(a.createdAt, b.createdAt)));
}

/**
 * Loads the orders of the other webshop to compare with, such as the one of last year. While another webshop loads,
 * `compared` is still the previous one.
 */
export function useStatisticsComparison(webshops: Readonly<Ref<WebshopPreview[]>>, comparedId: Readonly<Ref<string | null>>, onFailed: (error: unknown) => void) {
    const context = useContext();
    const compared = shallowRef<{ id: string; name: string; webshop: PrivateWebshop | null; orders: PrivateOrderWithTickets[] } | null>(null);
    const loading = ref(false);
    let manager: WebshopManager | null = null;
    let unsubscribe: (() => void) | null = null;

    function close() {
        unsubscribe?.();
        unsubscribe = null;
        manager?.closeDatabase();
        manager = null;
        loading.value = false;
    }

    watch(comparedId, async (id) => {
        close();
        const preview = webshops.value.find(webshop => webshop.id === id);
        if (!preview) {
            compared.value = null;
            return;
        }
        const current = new WebshopManager(context.value, preview);
        const signal = current.syncSignal;
        manager = current;
        loading.value = true;
        // Also when another tab finds out
        unsubscribe = current.onOrderAccessDenied(() => compared.value = null);
        try {
            // The offline copy can be old, and would replace the webshop in the menu
            await current.loadWebshop(false).catch(() => signal.throwIfAborted());
            await loadStatisticsOrders(current, (orders) => {
                compared.value = { id: preview.id, name: preview.meta.name, webshop: current.webshop, orders };
            }, undefined, { withTickets: false });
        } catch (error) {
            if (!isSyncCancelled(signal, error)) {
                onFailed(error);
            }
        } finally {
            if (manager === current) {
                loading.value = false;
            }
        }
    });

    onBeforeUnmount(close);

    return { compared, loading: computed(() => loading.value && compared.value?.id !== comparedId.value) };
}
