import { usePop } from '@stamhoofd/browser-navigation';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { onBeforeUnmount, ref } from 'vue';
import type { WebshopManager } from '../../WebshopManager';
import { isSyncAccessDenied, isSyncCancelled } from '../../repositories/syncProgress';

export function useTicketAccess(manager: WebshopManager) {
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
        unsubscribe();
    });

    manager.assertCachedOrderAccess(signal).then(() => {
        visible.value = active && !signal.aborted;
    }).catch((error: unknown) => {
        if (!active || isSyncCancelled(signal, error)) {
            return;
        }
        close();
        if (!isSyncAccessDenied(error)) {
            reportCaughtException('browser.dashboard.ticket_access')(error);
        }
    });
    return visible;
}
