import type { PaymentThumbnail } from '@stamhoofd/components/payments/paymentIcons.ts';
import { getPaymentProviderVisual, getPaymentThumbnail } from '@stamhoofd/components/payments/paymentIcons.ts';
import type { PaymentProvider, StamhoofdFilter } from '@stamhoofd/structures';
import { getPaymentProviderName, PaymentMethodHelper, PaymentStatus, PaymentType, PaymentTypeHelper } from '@stamhoofd/structures';
import { ApplicationFeeType } from '@stamhoofd/structures/settlements/ApplicationFeeType.js';
import { getSettlementChargeTypeName, SettlementChargeType } from '@stamhoofd/structures/settlements/SettlementChargeType.js';
import type { SettlementChargeGroup, SettlementDetails } from '@stamhoofd/structures/settlements/SettlementDetails.js';
import { getApplicationFeeStateFilter, SettlementApplicationFeeState, SettlementEntrySource } from '@stamhoofd/structures/settlements/SettlementDetails.js';
import { Formatter } from '@stamhoofd/utility';

/**
 * Everything in a payout with the same name, added together.
 */
export type SettlementLine = {
    id: string;
    name: string;
    description: string;
    thumbnail: PaymentThumbnail;
    count: number;
    price: number;

    /**
     * A cost is shown as a positive amount, while its entries lower the payout.
     */
    isCost: boolean;

    /**
     * Where the entries of this line are, and what selects them.
     */
    source: SettlementEntrySource;
    filter: StamhoofdFilter;
};

/**
 * The largest amounts first, because those explain most of the payout.
 */
function sortLines(lines: SettlementLine[]): SettlementLine[] {
    return lines.sort((a, b) => Math.abs(b.price) - Math.abs(a.price) || a.name.localeCompare(b.name));
}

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

function getApplicationFeeStateName(state: SettlementApplicationFeeState): string {
    switch (state) {
        case SettlementApplicationFeeState.Invoiced: return $t('Gefactureerd');
        case SettlementApplicationFeeState.Pending: return $t('Nog niet gefactureerd');
        case SettlementApplicationFeeState.Uncollectible: return $t('Nog niet gefactureerd: de vereniging of haar betaalaccount bestaat niet meer');
    }
}

/**
 * Who charged a cost. Empty for what is not a cost of anyone, such as a reserve.
 */
function getChargedBy(type: SettlementChargeType, { provider, platformName }: { provider: PaymentProvider; platformName: string }): string {
    switch (type) {
        case SettlementChargeType.ApplicationFeeService:
        case SettlementChargeType.ApplicationFeeTransfer:
            return $t('Aangerekend door {platform}', { platform: platformName });
        case SettlementChargeType.ProviderTransactionFee:
        case SettlementChargeType.ProviderAccountFee:
        case SettlementChargeType.Tax:
            return $t('Aangerekend door {platform}', { platform: getPaymentProviderName(provider) });
        case SettlementChargeType.Reserve:
        case SettlementChargeType.BalanceMovement:
        case SettlementChargeType.Adjustment:
        case SettlementChargeType.PartnerCommission:
            return '';
    }
}

/**
 * A commission is paid to this account: it is money that came in. Reserves, balance movements and
 * disputes go both ways, such as a reserve that is released again.
 */
function isRevenue({ type, amount }: SettlementChargeGroup): boolean {
    switch (type) {
        case SettlementChargeType.PartnerCommission:
            return true;
        case SettlementChargeType.Reserve:
        case SettlementChargeType.BalanceMovement:
        case SettlementChargeType.Adjustment:
            return amount > 0;
        default:
            return false;
    }
}

/**
 * Splits a payout in what came in (revenue) and what was withheld (costs).
 *
 * Refunds and chargebacks stay with the revenue, as negative amounts: they undo a payment. Costs are
 * positive amounts, so the payout is the revenue minus the costs.
 *
 * A Stripe payout can hold transaction costs of both Stripe and the platform: `platformName` tells
 * them apart.
 */
export function getSettlementLines(settlement: SettlementDetails, { platformName }: { platformName: string }): { revenue: SettlementLine[]; costs: SettlementLine[] } {
    const revenue: SettlementLine[] = [];
    const costs: SettlementLine[] = [];

    for (const { method, type, amount, count } of settlement.payments) {
        const methodName = PaymentMethodHelper.getNameCapitalized(method);

        revenue.push({
            id: [SettlementEntrySource.Payments, type, method].join('-'),
            name: type === PaymentType.Payment ? methodName : Formatter.capitalizeFirstLetter(PaymentTypeHelper.getName(type)) + ' · ' + methodName,
            description: '',
            thumbnail: getPaymentThumbnail({ method, type, status: PaymentStatus.Succeeded }),
            count,
            price: amount,
            isCost: false,
            source: SettlementEntrySource.Payments,
            filter: { method, type },
        });
    }

    for (const charge of settlement.charges) {
        const { type, method, amount, count } = charge;
        const typeName = getSettlementChargeTypeName(type);
        const isCost = !isRevenue(charge);

        (isCost ? costs : revenue).push({
            id: [SettlementEntrySource.Charges, type, method].join('-'),
            name: method ? typeName + ' · ' + PaymentMethodHelper.getNameCapitalized(method) : typeName,
            description: getChargedBy(type, { provider: settlement.provider, platformName }),
            thumbnail: getChargeThumbnail(charge, settlement.provider),
            count,
            price: isCost ? -amount : amount,
            isCost,
            source: SettlementEntrySource.Charges,
            filter: { type, method },
        });
    }

    for (const { type, state, amount, count } of settlement.applicationFees) {
        const isService = type === ApplicationFeeType.Service;

        revenue.push({
            id: [SettlementEntrySource.ApplicationFees, type, state].join('-'),
            name: isService ? $t('Servicekosten van verenigingen') : $t('Transactiekosten van verenigingen'),
            description: getApplicationFeeStateName(state),
            thumbnail: { icon: isService ? 'receipt' : 'card' },
            count,
            price: amount,
            isCost: false,
            source: SettlementEntrySource.ApplicationFees,
            filter: { $and: [{ type }, getApplicationFeeStateFilter(state)] },
        });
    }

    return { revenue: sortLines(revenue), costs: sortLines(costs) };
}
