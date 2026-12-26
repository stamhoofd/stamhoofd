import { useDismiss } from '@stamhoofd/browser-navigation';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PrivateOrder } from '@stamhoofd/structures';
import { onBeforeUnmount, ref } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import { isSyncAccessDenied, isSyncCancelled } from '../repositories/syncProgress';

export function useOrderPopupAccess(manager: WebshopManager, signal: AbortSignal) {
    const dismiss = useDismiss();
    return useOrderAccess(manager, signal, () => {
        dismiss({ force: true }).catch(reportCaughtException('browser.navigation.dismiss'));
    });
}

/** For a sheet with details of one order, which also closes when that order is deleted. */
export function useOrderSheetAccess(manager: WebshopManager, order: PrivateOrder) {
    const dismiss = useDismiss();
    const access = useOrderPopupAccess(manager, manager.syncSignal);
    const owner = {};

    manager.orders.eventBus.addListener(owner, 'deleted', async (orders) => {
        if (orders.some(o => o.id === order.id)) {
            await dismiss({ force: true });
        }
    });
    onBeforeUnmount(() => manager.orders.eventBus.removeListener(owner));

    return access;
}

export function useOrderAccess(manager: WebshopManager, signal: AbortSignal, closeView: () => void) {
    const visible = ref(false);
    let active = true;

    function close() {
        if (!active) {
            return;
        }
        active = false;
        visible.value = false;
        closeView();
    }

    const unsubscribe = manager.onOrderAccessDenied(close);
    onBeforeUnmount(() => {
        active = false;
        visible.value = false;
        unsubscribe();
    });

    async function checkAccess() {
        if (!active || signal.aborted) {
            return false;
        }
        try {
            await manager.assertCachedOrderAccess(signal);
            return active && !signal.aborted;
        } catch (error) {
            if (active && !isSyncCancelled(signal, error)) {
                const isDenied = isSyncAccessDenied(error);
                if (visible.value || !isDenied) {
                    Toast.fromError(error).show();
                }
                // When only the storage on this device fails, keep an open view with what the user already typed.
                if (isDenied || !visible.value) {
                    close();
                }
                if (!isDenied) {
                    reportCaughtException('browser.dashboard.order_access')(error);
                }
            }
            return false;
        }
    }

    void checkAccess().then((allowed) => {
        visible.value = allowed && active && !signal.aborted;
    });
    return { visible, checkAccess };
}
