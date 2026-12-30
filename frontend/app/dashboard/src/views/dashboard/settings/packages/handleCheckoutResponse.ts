import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { PaymentHandler } from '@stamhoofd/components/views/PaymentHandler';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { BaseOrganization, CheckoutResponse } from '@stamhoofd/structures';
import { PaymentStatus } from '@stamhoofd/structures';
import { PRO_FORMA_INVOICES_CHANGED } from '../credits/useProFormaInvoices';

/**
 * Shows how to pay (such as the transfer details), or that the payment succeeded
 */
export async function handleCheckoutResponse({ response, sellingOrganization, context, navigate }: {
    response: CheckoutResponse;
    sellingOrganization: BaseOrganization;
    context: SessionContext;
    navigate: NavigationActions;
}) {
    const payment = response.payment;
    const server = context.getOptionalAuthenticatedServerForOrganization(sellingOrganization.id);

    if (response.proFormaInvoice) {
        await GlobalEventBus.sendEvent(PRO_FORMA_INVOICES_CHANGED, null);
    }

    if (payment && payment.status !== PaymentStatus.Succeeded) {
        await PaymentHandler.handlePayment({
            server,
            organization: sellingOrganization,
            payment,
            paymentUrl: response.paymentUrl,
            paymentQRCode: response.paymentQRCode,
            navigate,
            transferSettings: sellingOrganization.meta.registrationPaymentConfiguration.transferSettings,
            type: 'registration',
            proFormaInvoice: response.proFormaInvoice?.createdInvoice ? null : response.proFormaInvoice,
        }, async (payment, navigate: NavigationActions) => {
            await navigate.show({
                components: [
                    AsyncComponent(() => import('@stamhoofd/components/payments/PaymentSuccessView.vue'), {
                        payment,
                    }),
                ],
                replace: 100, // autocorrects to all
                force: true,
            });
        }, () => {
            // Silently ignore for now
            console.log(payment);
        }, () => {
            // todo
        });
        return;
    }

    await navigate.show({
        components: [
            AsyncComponent(() => import('@stamhoofd/components/payments/PaymentSuccessView.vue'), {
                payment,
                fallback: {
                    title: $t('%1cZ'),
                },
            }),
        ],
        replace: 100, // autocorrects to all
        force: true,
    });
}
