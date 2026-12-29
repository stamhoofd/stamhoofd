import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { UitpasRegistration } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { RetryUitpasRegistrationRequest } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { Formatter } from '@stamhoofd/utility';

/** Sent after trying again, so all views show the new status */
export const uitpasRegistrationsChangedEvent = 'uitpasRegistrationsChanged';

function isUitpasUnreachable(error: unknown) {
    const errors = isSimpleErrors(error) ? error.errors : isSimpleError(error) ? [error] : [];
    return errors.some(({ code }) => code.startsWith('uitpas_unreachable'));
}

/**
 * Tries again to register or cancel what failed, and shows the result. Everything that failed for an order is tried at once.
 * This continues when the view is closed: the server doesn't stop either, and other views show the result.
 */
export function useRetryUitpasRegistrations(webshopId: string) {
    const context = useContext();

    return async (registrations: UitpasRegistration[]): Promise<void> => {
        const orderIds = Formatter.uniqueArray(registrations.filter(r => r.isFailed).map(r => r.orderId));
        if (orderIds.length === 0) {
            Toast.info($t('Alles is al in orde bij UiTPAS.')).show();
            return;
        }

        const toast = new Toast($t('Opnieuw proberen bij UiTPAS'), 'spinner').setHide(null).show();
        let failed = 0;
        let lastError: unknown = null;
        for (const [index, orderId] of orderIds.entries()) {
            try {
                await context.value.authenticatedServer.request({
                    method: 'POST',
                    path: '/webshop/' + encodeURIComponent(webshopId) + '/uitpas-registrations/retry',
                    body: RetryUitpasRegistrationRequest.create({ orderId }),
                    shouldRetry: false,
                    timeout: 60 * 1000,
                });
            } catch (e) {
                failed++;
                lastError = e;
                if (isUitpasUnreachable(e)) {
                    // Would also fail for the other orders
                    failed += orderIds.length - index - 1;
                    break;
                }
            }
        }
        toast.hide();
        GlobalEventBus.sendEvent(uitpasRegistrationsChangedEvent, null).catch(reportCaughtException('browser.application.event_listener'));

        if (failed === 0) {
            Toast.success($t('Gelukt! Alles is in orde bij UiTPAS.')).show();
        } else if (failed === orderIds.length) {
            Toast.fromError(lastError).show();
        } else {
            Toast.warning($t('Bij {failed} van de {total} bestellingen is het opnieuw niet gelukt.', { failed: failed.toString(), total: orderIds.length.toString() })).show();
        }
    };
}
