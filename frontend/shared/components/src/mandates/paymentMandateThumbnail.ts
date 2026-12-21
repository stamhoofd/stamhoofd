import mastercard from '@stamhoofd/assets/images/partners/icons/mastercard.svg';
import visa from '@stamhoofd/assets/images/partners/icons/visa.svg';
import type { PaymentMandate } from '@stamhoofd/structures/PaymentMandate.js';
import { PaymentMandateStatus, PaymentMandateType } from '@stamhoofd/structures/PaymentMandate.js';
import type { PaymentThumbnail } from '../payments/paymentIcons.ts';

/** The logo of the card brand with a margin, or an icon, and the status of the mandate as badge with its tooltip. */
export function getPaymentMandateThumbnail(mandate: PaymentMandate): { thumbnail: PaymentThumbnail; tooltip: string | null } {
    const thumbnail: PaymentThumbnail = {
        ...getPaymentMandateLogo(mandate),
        variant: mandate.status === PaymentMandateStatus.Invalid ? 'error' : 'gray',
        iconSize: 'large',
        badgeSize: 'medium',
    };

    if (mandate.status === PaymentMandateStatus.Invalid) {
        return { thumbnail: { ...thumbnail, badge: 'error', badgeVariant: 'error' }, tooltip: $t('%1S9') };
    }
    if (mandate.status === PaymentMandateStatus.Pending) {
        return { thumbnail: { ...thumbnail, badge: 'clock', badgeVariant: 'gray' }, tooltip: $t('%1SQ') };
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
