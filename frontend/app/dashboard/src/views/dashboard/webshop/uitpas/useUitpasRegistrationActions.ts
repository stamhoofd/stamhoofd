import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { UitpasRegistration } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { RetryUitpasRegistrationRequest, UitpasRegistrationStatus } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { Formatter } from '@stamhoofd/utility';

/** Sent after registering or trying again, so all views show the new status */
export const uitpasRegistrationsChangedEvent = 'uitpasRegistrationsChanged';

function isUitpasUnreachable(error: unknown) {
    const errors = isSimpleErrors(error) ? error.errors : isSimpleError(error) ? [error] : [];
    return errors.some(({ code }) => code.startsWith('uitpas_unreachable'));
}

/**
 * Registers or cancels what UiTPAS doesn't know yet, one order at a time, and shows the result.
 * This continues when the view is closed: the server doesn't stop either, and other views show the result.
 */
export function useUitpasRegistrationActions(webshopId: string) {
    const context = useContext();

    async function sendOrders(registrations: UitpasRegistration[], message: string, includeNotRegistered: boolean) {
        const orderIds = Formatter.uniqueArray(registrations.map(r => r.orderId));
        if (orderIds.length === 0) {
            Toast.info($t('Alles is al in orde bij UiTPAS.')).show();
            return;
        }

        const toast = new Toast(message, 'spinner').setHide(null).setProgress(orderIds.length > 1 ? 0 : null).show();
        let failed = 0;
        let lastError: unknown = null;
        for (const [index, orderId] of orderIds.entries()) {
            try {
                await context.value.authenticatedServer.request({
                    method: 'POST',
                    path: '/webshop/' + encodeURIComponent(webshopId) + '/uitpas-registrations/retry',
                    body: RetryUitpasRegistrationRequest.create({ orderId, includeNotRegistered }),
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
            if (orderIds.length > 1) {
                toast.setProgress((index + 1) / orderIds.length);
            }
        }
        toast.hide();
        GlobalEventBus.sendEvent(uitpasRegistrationsChangedEvent, null).catch(reportCaughtException('browser.application.event_listener'));

        if (failed === 0) {
            Toast.success($t('Gelukt! Alles is in orde bij UiTPAS.')).show();
        } else if (failed === orderIds.length) {
            Toast.fromError(lastError).show();
        } else {
            Toast.warning($t('Bij {failed} van de {total} bestellingen is het niet gelukt.', { failed: failed.toString(), total: orderIds.length.toString() })).show();
        }
    }

    return {
        /** Tries again what failed. Everything that failed for an order is tried at once. */
        async retry(registrations: UitpasRegistration[]) {
            await sendOrders(registrations.filter(r => r.isFailed), $t('Opnieuw proberen bij UiTPAS'), false);
        },

        /** Registers the numbers of orders that were placed before the UiTPAS event was linked. This can change the price of the orders. */
        async register(getRegistrations: () => Promise<UitpasRegistration[]> | UitpasRegistration[]): Promise<void> {
            const confirmed = await CenteredMessage.confirm({
                title: $t('Registreren bij UiTPAS?'),
                description: $t('Rekent UiTPAS een ander kansentarief aan dan wat betaald is? Dan past de prijs van de bestelling zich aan. Je ziet bij de bestelling hoeveel je nog moet ontvangen of terugbetalen.'),
                confirmText: $t('Registreren'),
                destructive: false,
            });
            if (!confirmed) {
                return;
            }
            const registrations = await getRegistrations();
            await sendOrders(registrations.filter(r => r.status === UitpasRegistrationStatus.NotRegistered), $t('Registreren bij UiTPAS'), true);
        },
    };
}
