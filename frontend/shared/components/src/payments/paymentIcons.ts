import bancontact from '@stamhoofd/assets/images/partners/icons/bancontact.svg';
import bancontactPay from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import ideal from '@stamhoofd/assets/images/partners/icons/ideal.svg';
import mastercard from '@stamhoofd/assets/images/partners/icons/mastercard.svg';
import visa from '@stamhoofd/assets/images/partners/icons/visa.svg';
import { PaymentMethod, PaymentStatus, PaymentType, PaymentTypeHelper } from '@stamhoofd/structures';
import type { PaymentMandate } from '@stamhoofd/structures/PaymentMandate.js';
import { PaymentMandateStatus, PaymentMandateType } from '@stamhoofd/structures/PaymentMandate.js';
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
    badgeVariant?: IconVariant;
};

/** The logo of the payment method with a margin, or an icon, and the status or type of the payment as badge. */
export function getPaymentThumbnail(payment: { method: PaymentMethod; type: PaymentType; status: PaymentStatus }): PaymentThumbnail {
    return {
        ...getPaymentMethodThumbnail(payment.method, payment.type),
        ...getPaymentBadge(payment),
    };
}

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

/** The logo of the card brand with a margin, or an icon, and the status of the mandate as badge with its tooltip. */
export function getPaymentMandateThumbnail(mandate: PaymentMandate): { thumbnail: PaymentThumbnail; tooltip: string | null } {
    const thumbnail: PaymentThumbnail = {
        ...getPaymentMandateLogo(mandate),
        variant: mandate.status === PaymentMandateStatus.Invalid ? 'error' : 'gray',
    };

    if (mandate.status === PaymentMandateStatus.Invalid) {
        return { thumbnail: { ...thumbnail, badge: 'error', badgeVariant: 'error' }, tooltip: $t('%1S9') };
    }
    if (mandate.status === PaymentMandateStatus.Pending) {
        return { thumbnail: { ...thumbnail, badge: 'clock' }, tooltip: $t('%1SQ') };
    }
    if (mandate.isDefault) {
        return { thumbnail: { ...thumbnail, badge: 'success', badgeVariant: 'success' }, tooltip: $t('%1QF') };
    }
    return { thumbnail, tooltip: null };
}

function getPaymentMandateLogo(mandate: PaymentMandate): Pick<PaymentThumbnail, 'src' | 'fit' | 'icon'> {
    if (mandate.type !== PaymentMandateType.CreditCard) {
        return { icon: 'bank' };
    }
    switch (mandate.details.brand) {
        case 'Mastercard': return { src: mastercard, fit: 'contain', icon: 'card' };
        case 'Visa': return { src: visa, fit: 'contain', icon: 'card' };
        default: return { icon: 'card' };
    }
}
