import { PaymentMethod, PaymentStatus, PaymentType } from '@stamhoofd/structures';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';

// Shared by the payment list row and the payment filters.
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

export function getPaymentMethodIcon(method: PaymentMethod, type: PaymentType = PaymentType.Payment): string {
    switch (method) {
        case PaymentMethod.Bancontact: return 'card';
        case PaymentMethod.Payconiq: return 'card';
        case PaymentMethod.iDEAL: return 'bank';
        case PaymentMethod.CreditCard: return 'card';
        case PaymentMethod.PointOfSale: return 'location';
        case PaymentMethod.Transfer: return 'bank';
        case PaymentMethod.DirectDebit: return 'date-time';
        case PaymentMethod.AccountDeductions: return 'arrow-swap';
        case PaymentMethod.Unknown: return type === PaymentType.Reallocation ? 'wand' : 'help';
    }
}
