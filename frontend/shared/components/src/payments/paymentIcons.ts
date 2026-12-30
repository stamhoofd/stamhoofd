import bancontact from '@stamhoofd/assets/images/partners/icons/bancontact.svg';
import bancontactPay from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import ideal from '@stamhoofd/assets/images/partners/icons/ideal.svg';
import mastercard from '@stamhoofd/assets/images/partners/icons/mastercard.svg';
import mollie from '@stamhoofd/assets/images/partners/icons/mollie-square.png';
import stripe from '@stamhoofd/assets/images/partners/icons/stripe-square.svg';
import { PaymentMethod, PaymentProvider, PaymentStatus, PaymentType, PaymentTypeHelper } from '@stamhoofd/structures';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import type { ThumbnailBadge } from '@stamhoofd/ui/typography/ThumbnailBadge';

export function getPaymentStatusStyle(status: PaymentStatus): { icon: string; color: IconVariant } {
    switch (status) {
        case PaymentStatus.Succeeded:
            return { icon: 'success', color: 'success' };
        case PaymentStatus.Failed:
            return { icon: 'error', color: 'error' };
        case PaymentStatus.Pending:
        case PaymentStatus.Created:
            return { icon: 'hourglass', color: 'warning' };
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
        case PaymentMethod.Credits: return { icon: 'ticket' };
        case PaymentMethod.Unknown: return { icon: type === PaymentType.Reallocation ? 'wand' : 'help' };
    }
}

/** The logo of a payment provider (src) when there is one, and an icon to show when there is no logo or it fails to load. */
export function getPaymentProviderVisual(provider: PaymentProvider): { src?: string; icon: string } {
    switch (provider) {
        case PaymentProvider.Mollie: return { src: mollie, icon: 'card' };
        case PaymentProvider.Stripe: return { src: stripe, icon: 'card' };
        case PaymentProvider.Payconiq: return { src: bancontactPay, icon: 'card' };
        case PaymentProvider.Buckaroo: return { icon: 'card' };
    }
}

/** The logo of the provider on the full square, or an icon. */
export function getPaymentProviderThumbnail(provider: PaymentProvider): PaymentThumbnail {
    return { ...getPaymentProviderVisual(provider), iconSize: 'large', variant: provider === PaymentProvider.Payconiq ? 'white' : 'gray' };
}

/** Props of a large STThumbnail with the logo of a payment method, provider or mandate. */
export type PaymentThumbnail = {
    src?: string;
    fit?: 'contain';
    icon: string;
    iconSize?: 'large';
    variant?: 'gray' | 'white' | 'error';
    badge?: string;
    badgeVariant?: IconVariant | 'gray';
    badges?: ThumbnailBadge[];
    badgeSize?: 'medium';
};

/** The logo of the payment method with a margin, or a 24 px icon, with the type and status of the payment as badges. */
export function getPaymentThumbnail(payment: { method: PaymentMethod; type: PaymentType; status: PaymentStatus }): PaymentThumbnail {
    const badges = getPaymentBadges(payment);
    return {
        ...getPaymentMethodThumbnail(payment),
        ...(badges.length ? { badges } : {}),
    };
}

/** Without badges, for a row that says the type and status in text. */
export function getPaymentMethodThumbnail({ method, type }: { method: PaymentMethod; type: PaymentType }): PaymentThumbnail {
    return { ...getPaymentMethodSquare(method, type), iconSize: 'large' };
}

/** Reproduces the legacy PaymentMethodIcon of list rows. getPaymentMethodVisual differs on purpose: it is for filters and pills. */
function getPaymentMethodSquare(method: PaymentMethod, type: PaymentType): PaymentThumbnail {
    switch (method) {
        case PaymentMethod.Bancontact: return { src: bancontact, fit: 'contain', icon: 'card', variant: 'gray' };
        case PaymentMethod.Payconiq: return { src: bancontactPay, fit: 'contain', icon: 'card', variant: 'white' };
        case PaymentMethod.iDEAL: return { src: ideal, fit: 'contain', icon: 'bank', variant: 'gray' };
        case PaymentMethod.CreditCard: return { src: mastercard, fit: 'contain', icon: 'card', variant: 'gray' };
        case PaymentMethod.PointOfSale: return { icon: 'location' };
        case PaymentMethod.Transfer: return { icon: 'bank' };
        case PaymentMethod.DirectDebit:
        case PaymentMethod.AccountDeductions: return { icon: 'bank', variant: 'gray' };
        case PaymentMethod.Credits: return { icon: 'ticket' };
        case PaymentMethod.Unknown: return { icon: type === PaymentType.Reallocation ? 'wand' : 'bank' };
    }
}

/** The type and the status, stacked in this order, like the legacy PaymentRow. */
function getPaymentBadges(payment: { method: PaymentMethod; type: PaymentType; status: PaymentStatus }): ThumbnailBadge[] {
    const badges: ThumbnailBadge[] = [];
    if (payment.type !== PaymentType.Payment && payment.method !== PaymentMethod.Unknown) {
        badges.push({ icon: PaymentTypeHelper.getIcon(payment.type), variant: 'primary' });
    }
    if (payment.status === PaymentStatus.Failed) {
        badges.push({ icon: 'disabled', variant: 'error' });
    }
    if (payment.status === PaymentStatus.Pending || payment.status === PaymentStatus.Created) {
        badges.push({ icon: 'hourglass', variant: 'primary' });
    }
    return badges;
}
