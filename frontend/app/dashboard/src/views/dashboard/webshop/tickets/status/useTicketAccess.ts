import { usePop } from '@stamhoofd/browser-navigation';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { onBeforeUnmount, ref } from 'vue';
import type { WebshopManager } from '../../WebshopManager';
import { isSyncAccessDenied, isSyncCancelled } from '../../repositories/syncProgress';

export function useTicketAccess(manager: WebshopManager, secret?: string) {
    const visible = ref(false);
    const pop = usePop();
    const signal = manager.syncSignal;
    let active = true;

    function close() {
        if (!active) {
            return;
        }
        active = false;
        visible.value = false;
        pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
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
                    reportCaughtException('browser.dashboard.ticket_access')(error);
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
