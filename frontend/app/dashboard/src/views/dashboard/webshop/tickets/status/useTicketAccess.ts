import { usePop } from '@stamhoofd/browser-navigation';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { WebshopManager } from '../../WebshopManager';
import { useOrderAccess } from '../../orders/useOrderAccess';

export function useTicketAccess(manager: WebshopManager) {
    const pop = usePop();
    return useOrderAccess(manager, manager.syncSignal, () => {
        pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
    });
}
