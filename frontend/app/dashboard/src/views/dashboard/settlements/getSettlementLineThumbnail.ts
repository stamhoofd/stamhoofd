import type { PaymentThumbnail } from '@stamhoofd/components/payments/paymentIcons.ts';
import { getPaymentProviderVisual, getPaymentThumbnail } from '@stamhoofd/components/payments/paymentIcons.ts';
import type { PaymentProvider } from '@stamhoofd/structures';
import { PaymentStatus, PaymentType } from '@stamhoofd/structures';
import { ApplicationFeeType } from '@stamhoofd/structures/settlements/ApplicationFeeType.js';
import { SettlementChargeType } from '@stamhoofd/structures/settlements/SettlementChargeType.js';
import type { SettlementChargeGroup } from '@stamhoofd/structures/settlements/SettlementDetails.js';
import { SettlementEntrySource } from '@stamhoofd/structures/settlements/SettlementDetails.js';
import type { SettlementLine } from '@stamhoofd/structures/settlements/SettlementLine.js';

/**
 * Transaction costs show the payment method they were charged for. What the provider charges or pays
 * without a payment shows its own logo, the other charges an icon for what they are.
 */
function getChargeThumbnail(charge: SettlementChargeGroup, provider: PaymentProvider): PaymentThumbnail {
    switch (charge.type) {
        case SettlementChargeType.ProviderTransactionFee:
        case SettlementChargeType.ApplicationFeeTransfer:
            if (charge.method) {
                return getPaymentThumbnail({ method: charge.method, type: PaymentType.Payment, status: PaymentStatus.Succeeded });
            }
            return charge.type === SettlementChargeType.ProviderTransactionFee ? getPaymentProviderVisual(provider) : { icon: 'card', variant: 'gray' };
        case SettlementChargeType.ProviderAccountFee:
        case SettlementChargeType.PartnerCommission:
            return getPaymentProviderVisual(provider);
        case SettlementChargeType.ApplicationFeeService: return { icon: 'receipt', variant: 'gray' };
        case SettlementChargeType.Tax: return { icon: 'calculator', variant: 'gray' };
        case SettlementChargeType.Reserve: return { icon: 'lock', variant: 'gray' };
        case SettlementChargeType.BalanceMovement: return { icon: 'arrow-swap', variant: 'gray' };
        case SettlementChargeType.Adjustment: return { icon: 'chargeback', variant: 'gray' };
    }
}

export function getSettlementLineThumbnail(line: SettlementLine, provider: PaymentProvider): PaymentThumbnail {
    switch (line.source) {
        case SettlementEntrySource.Payments:
            return getPaymentThumbnail({ method: line.group.method, type: line.group.type, status: PaymentStatus.Succeeded });
        case SettlementEntrySource.Charges:
            return getChargeThumbnail(line.group, provider);
        case SettlementEntrySource.ApplicationFees:
            return { icon: line.group.type === ApplicationFeeType.Service ? 'receipt' : 'card' };
    }
}
