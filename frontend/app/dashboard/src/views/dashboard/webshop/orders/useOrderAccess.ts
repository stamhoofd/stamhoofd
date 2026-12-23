import { useDismiss } from '@stamhoofd/browser-navigation';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { onBeforeUnmount, ref } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import { isSyncAccessDenied, isSyncCancelled } from '../repositories/syncProgress';

export function useOrderPopupAccess(manager: WebshopManager, signal: AbortSignal) {
    const dismiss = useDismiss();
    return useOrderAccess(manager, signal, () => {
        dismiss({ force: true }).catch(reportCaughtException('browser.navigation.dismiss'));
    });
}

export function useOrderAccess(manager: WebshopManager, signal: AbortSignal, closeView: () => void, secret?: string) {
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
            if (secret) {
                const conflict = await manager.tickets.getScanConflict(secret, signal);
                if (conflict && active && !signal.aborted) {
                    new Toast(conflict.getHuman(), 'warning yellow').show();
                    close();
                    return false;
                }
            }
            return active && !signal.aborted;
        } catch (error) {
            if (active && !isSyncCancelled(signal, error)) {
                if (visible.value) {
                    Toast.fromError(error).show();
                }
                close();
                if (!isSyncAccessDenied(error)) {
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
