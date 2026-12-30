import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { PrivateOrderWithTickets, PrivateWebshop, WebshopPreview } from '@stamhoofd/structures';
import { Sorter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { isSyncCancelled } from '../repositories/syncProgress';
import { WebshopManager } from '../WebshopManager';
import { getFingerprint, loadStatisticsOrders } from './loadStatisticsOrders';
import { useLiveUpdates } from './useLiveUpdates';

/** Most webshops to compare with are closed, so this looks for new orders less often than the page itself. */
const updateInterval = 5 * 60 * 1000;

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
export function useComparedWebshop(webshops: Readonly<Ref<WebshopPreview[]>>, comparedId: Readonly<Ref<string | null>>, onFailed: (error: unknown) => void) {
    const context = useContext();
    const compared = shallowRef<{ id: string; name: string; webshop: PrivateWebshop | null; orders: PrivateOrderWithTickets[]; isOutdated: boolean } | null>(null);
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

    /** Stops comparing. A download that fails because the access is gone also reports that itself. */
    function fail(current: WebshopManager, error: unknown) {
        if (manager !== current) {
            return;
        }
        close();
        stop();
        compared.value = null;
        onFailed(error);
    }

    async function load(current: WebshopManager) {
        const { id, meta } = current.preview;
        let orders: PrivateOrderWithTickets[] = [];
        const { syncError } = await loadStatisticsOrders(current, loaded => orders = loaded, { withTickets: false });
        if (manager !== current) {
            return;
        }
        const previous = compared.value;
        if (previous?.id === id && previous.isOutdated === !!syncError && getFingerprint(previous.orders) === getFingerprint(orders)) {
            return;
        }
        compared.value = { id, name: meta.name, webshop: current.webshop, orders, isOutdated: !!syncError };
    }

    const { start, stop } = useLiveUpdates(async () => {
        if (manager && !loading.value) {
            await load(manager);
        }
    }, updateInterval);

    watch(comparedId, async (id) => {
        close();
        const preview = webshops.value.find(webshop => webshop.id === id);
        if (!preview) {
            stop();
            compared.value = null;
            return;
        }
        const current = new WebshopManager(context.value, preview);
        const signal = current.syncSignal;
        manager = current;
        loading.value = true;
        // Also when another tab finds out
        unsubscribe = current.onOrderAccessDenied(() => fail(current, current.orderAccessError()));
        try {
            // The offline copy can be old, and would replace the webshop in the menu
            await current.loadWebshop(false).catch(() => signal.throwIfAborted());
            await load(current);
        } catch (error) {
            if (!isSyncCancelled(signal, error)) {
                fail(current, error);
            }
        } finally {
            if (manager === current) {
                loading.value = false;
                start(true);
            }
        }
    });

    onBeforeUnmount(close);

    return { compared, loading: computed(() => loading.value && compared.value?.id !== comparedId.value) };
}
