import bancontact from '@stamhoofd/assets/images/partners/icons/bancontact.svg';
import bancontactPay from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import ideal from '@stamhoofd/assets/images/partners/icons/ideal.svg';
import mastercard from '@stamhoofd/assets/images/partners/icons/mastercard.svg';
import { PaymentMethod, PaymentStatus, PaymentType, PaymentTypeHelper } from '@stamhoofd/structures';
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

/** Props of a large STThumbnail with the logo of a payment method or mandate. */
export type PaymentThumbnail = {
    src?: string;
    fit?: 'contain';
    icon: string;
    variant?: 'gray' | 'white' | 'error';
    badge?: string;
    badgeVariant?: IconVariant | 'gray';
};

/** The logo of the payment method with a margin, or an icon, and the status or type of the payment as badge. */
export function getPaymentThumbnail(payment: { method: PaymentMethod; type: PaymentType; status: PaymentStatus }): PaymentThumbnail {
    return {
        ...getPaymentMethodThumbnail(payment.method, payment.type),
        ...getPaymentBadge(payment),
    };
}

/** Reproduces the legacy PaymentMethodIcon of list rows. getPaymentMethodVisual differs on purpose: it is for filters and pills. */
function getPaymentMethodThumbnail(method: PaymentMethod, type: PaymentType): PaymentThumbnail {
    switch (method) {
        case PaymentMethod.Bancontact: return { src: bancontact, fit: 'contain', icon: 'card', variant: 'gray' };
        case PaymentMethod.Payconiq: return { src: bancontactPay, fit: 'contain', icon: 'card', variant: 'white' };
        case PaymentMethod.iDEAL: return { src: ideal, fit: 'contain', icon: 'bank', variant: 'gray' };
        case PaymentMethod.CreditCard: return { src: mastercard, fit: 'contain', icon: 'card', variant: 'gray' };
        case PaymentMethod.PointOfSale: return { icon: 'location' };
        case PaymentMethod.Transfer: return { icon: 'bank' };
        case PaymentMethod.DirectDebit:
        case PaymentMethod.AccountDeductions: return { icon: 'bank', variant: 'gray' };
        case PaymentMethod.Unknown: return { icon: type === PaymentType.Reallocation ? 'wand' : 'bank' };
    }
}

/** A failed or pending status goes before the type, because the type is also in the text of the row. */
function getPaymentBadge(payment: { method: PaymentMethod; type: PaymentType; status: PaymentStatus }): Pick<PaymentThumbnail, 'badge' | 'badgeVariant'> {
    if (payment.status === PaymentStatus.Failed) {
        return { badge: 'disabled', badgeVariant: 'error' };
    }
    if (payment.status === PaymentStatus.Pending || payment.status === PaymentStatus.Created) {
        return { badge: 'hourglass', badgeVariant: 'primary' };
    }
    if (payment.type !== PaymentType.Payment && payment.method !== PaymentMethod.Unknown) {
        return { badge: PaymentTypeHelper.getIcon(payment.type), badgeVariant: 'primary' };
    }
    return {};
}
