import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, deepSetArray, PatchableArray } from '@stamhoofd/common-encoding';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Payment, PaymentGeneral, PaymentMethod, PaymentStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

export function useMarkPaymentsPaid() {
    const context = useContext();

    return (payments: PaymentGeneral[], paid = true) => {
        return markPaymentsPaid(context.value, payments, paid);
    };
}

async function markPaymentsPaid(context: SessionContext, payments: PaymentGeneral[], paid = true) {
    const data: PatchableArrayAutoEncoder<Payment> = new PatchableArray();
    const changes = payments.filter(payment => payment.canChangeStatus && (payment.status === PaymentStatus.Succeeded) !== paid);
    if (!changes.length && payments.some(payment => !payment.canChangeStatus)) {
        const message = payments.some(payment => ![PaymentMethod.Unknown, PaymentMethod.Transfer, PaymentMethod.PointOfSale].includes(payment.method))
            ? $t('%MX')
            : $t('Je kan de betaalstatus van een betaling van nul euro niet wijzigen.');
        Toast.error(message).show();
        return false;
    }
    for (const payment of changes) {
        data.addPatch(Payment.patch({
            id: payment.id,
            status: paid ? PaymentStatus.Succeeded : PaymentStatus.Created,
        }));
    }

    if (changes.length > 0) {
        const amount = Formatter.price(changes.reduce((total, payment) => total + payment.price, 0));
        const summary = changes.length === 1
            ? $t('Je wijzigt 1 betaling van {amount}.', { amount })
            : $t('Je wijzigt {count} betalingen voor in totaal {amount}.', { count: changes.length, amount });
        const hasOrder = changes.some(payment => payment.webshopIds.length > 0);
        if (!await CenteredMessage.confirm({
            title: $t('%MY'),
            confirmText: paid ? $t('%1JQ') : $t('%MZ'),
            description: paid && hasOrder ? [summary, $t('%Ma')].join('\n\n') : summary,
        })) {
            return false;
        }

        try {
            const response = await context.authenticatedServer.request({
                method: 'PATCH',
                path: '/organization/payments',
                body: data,
                decoder: new ArrayDecoder(PaymentGeneral as Decoder<PaymentGeneral>),
                shouldRetry: false,
            });

            deepSetArray(payments, response.data);

            new Toast($t('%Mb'), 'success').setHide(3000).show();

            for (const payment of response.data) {
                GlobalEventBus.sendEvent('paymentPatch', payment).catch(reportCaughtException('browser.application.event_listener'));
            }
            return true;
        } catch (e) {
            Toast.fromError(e).show();
        }
    } else {
        new Toast(paid ? $t('%Mc') : payments.length === 1 ? $t('%Md') : $t('%Me'), 'error red').show();
    }
    return false;
}
