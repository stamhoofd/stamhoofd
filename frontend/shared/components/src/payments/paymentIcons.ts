import bancontact from '@stamhoofd/assets/images/partners/icons/bancontact.svg';
import bancontactPay from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import ideal from '@stamhoofd/assets/images/partners/icons/ideal.svg';
import { PaymentMethod, PaymentStatus, PaymentType } from '@stamhoofd/structures';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';

export function getPaymentStatusStyle(status: PaymentStatus): { icon: string; color: IconVariant } {
    switch (status) {
        case PaymentStatus.Succeeded:
            return { icon: 'success', color: 'success' };
        case PaymentStatus.Failed:
            return { icon: 'error', color: 'error' };
        case PaymentStatus.Pending:
        case PaymentStatus.Created:
            return { icon: 'clock', color: 'warning' };
    }
}

/** The logo of the payment provider (src) when there is one, and an icon to show when there is no logo or it fails to load. */
export function getPaymentMethodVisual(method: PaymentMethod, type: PaymentType = PaymentType.Payment): { src?: string; icon: string } {
    switch (method) {
        case PaymentMethod.Bancontact: return { src: bancontact, icon: 'card' };
        case PaymentMethod.Payconiq: return { src: bancontactPay, icon: 'card' };
        case PaymentMethod.iDEAL: return { src: ideal, icon: 'bank' };
        case PaymentMethod.CreditCard: return { icon: 'card' };
        case PaymentMethod.PointOfSale: return { icon: 'location' };
        case PaymentMethod.Transfer: return { icon: 'bank' };
        case PaymentMethod.DirectDebit: return { icon: 'date-time' };
        case PaymentMethod.AccountDeductions: return { icon: 'arrow-swap' };
        case PaymentMethod.Unknown: return { icon: type === PaymentType.Reallocation ? 'wand' : 'help' };
    }
}
