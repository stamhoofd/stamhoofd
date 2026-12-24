import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilter';
import { Formatter } from '@stamhoofd/utility';

import { PaymentMethodHelper } from '../PaymentMethod.js';
import { getPaymentProviderName, PaymentProvider } from '../PaymentProvider.js';
import { PaymentType, PaymentTypeHelper } from '../PaymentType.js';
import { ApplicationFeeType } from './ApplicationFeeType.js';
import { getSettlementChargeTypeName, SettlementChargeType } from './SettlementChargeType.js';
import type { Settlement } from './Settlement.js';
import type {
    SettlementApplicationFeeGroup,
    SettlementChargeGroup,
    SettlementDetails,
    SettlementPaymentGroup,
} from './SettlementDetails.js';
import {
    getApplicationFeeStateFilter,
    SettlementApplicationFeeState,
    SettlementEntrySource,
} from './SettlementDetails.js';
import { SettlementStatus } from './SettlementStatus.js';

/**
 * Everything in a payout with the same name, added together.
 */
export type SettlementLine = {
    id: string;
    name: string;
    description: string;

    /**
     * The invoice that bills a cost. Null when it is not known (yet), and for revenue.
     */
    invoiceName: string | null;
    count: number;
    price: number;

    /**
     * A cost is shown as a positive amount, while its entries lower the payout.
     */
    isCost: boolean;

    /**
     * Selects the entries of this line within its source.
     */
    filter: StamhoofdFilter;
} & (
    | { source: SettlementEntrySource.Payments; group: SettlementPaymentGroup }
    | { source: SettlementEntrySource.Charges; group: SettlementChargeGroup }
    | { source: SettlementEntrySource.ApplicationFees; group: SettlementApplicationFeeGroup }
);

export type SettlementLines = {
    revenue: SettlementLine[];
    costs: SettlementLine[];
    revenueTotal: number;

    /**
     * Positive, like the costs themselves.
     */
    costsTotal: number;
};

/**
 * The largest amounts first, because those explain most of the payout.
 */
function sortLines(lines: SettlementLine[]): SettlementLine[] {
    return lines.sort(
        (a, b) =>
            Math.abs(b.price) - Math.abs(a.price) ||
            a.name.localeCompare(b.name) ||
            a.id.localeCompare(b.id),
    );
}

function getTotal(lines: SettlementLine[]): number {
    return lines.reduce((total, line) => total + line.price, 0);
}

function getApplicationFeeStateName(state: SettlementApplicationFeeState): string {
    switch (state) {
        case SettlementApplicationFeeState.Invoiced:
            return $t('Gefactureerd');
        case SettlementApplicationFeeState.Pending:
            return $t('Nog niet gefactureerd');
        case SettlementApplicationFeeState.Uncollectible:
            return $t(
                'Nog niet gefactureerd: de vereniging of haar betaalaccount bestaat niet meer',
            );
    }
}

/**
 * Who charged a cost. Empty for what is not a cost of anyone, such as a reserve.
 */
function getChargedBy(
    type: SettlementChargeType,
    { provider, platformName }: { provider: PaymentProvider; platformName: string },
): string {
    switch (type) {
        case SettlementChargeType.ApplicationFeeService:
        case SettlementChargeType.ApplicationFeeTransfer:
            return $t('Aangerekend door {platform}', { platform: platformName });
        case SettlementChargeType.ProviderTransactionFee:
        case SettlementChargeType.ProviderAccountFee:
        case SettlementChargeType.Tax:
            return $t('Aangerekend door {platform}', {
                platform: getPaymentProviderName(provider),
            });
        case SettlementChargeType.Reserve:
        case SettlementChargeType.BalanceMovement:
        case SettlementChargeType.Adjustment:
        case SettlementChargeType.PartnerCommission:
            return '';
    }
}

/**
 * How an invoice is called: its number, as printed on the invoice. Stripe doesn't share the number
 * of its monthly invoices, so those are stored as `stripe-YYYY-MM` and named after their month.
 */
export function getSettlementInvoiceName(providerInvoiceId: string): string {
    const stripeMonth = providerInvoiceId.match(/^stripe-(\d{4})-(\d{2})$/);

    if (stripeMonth) {
        const [, year, month] = stripeMonth;
        return (
            getPaymentProviderName(PaymentProvider.Stripe) +
            ' · ' +
            Formatter.month(parseInt(month)) +
            ' ' +
            year
        );
    }
    return providerInvoiceId;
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
export function getSettlementLines(
    settlement: SettlementDetails,
    { platformName }: { platformName: string },
): SettlementLines {
    const revenue: SettlementLine[] = [];
    const costs: SettlementLine[] = [];

    for (const group of settlement.payments) {
        const { method, type, amount, count } = group;
        const methodName = PaymentMethodHelper.getNameCapitalized(method);

        revenue.push({
            id: [SettlementEntrySource.Payments, type, method].join('-'),
            name:
                type === PaymentType.Payment
                    ? methodName
                    : Formatter.capitalizeFirstLetter(PaymentTypeHelper.getName(type)) +
                      ' · ' +
                      methodName,
            description: '',
            invoiceName: null,
            count,
            price: amount,
            isCost: false,
            source: SettlementEntrySource.Payments,
            group,
            filter: { method, type },
        });
    }

    for (const charge of settlement.charges) {
        const { type, method, providerInvoiceId, amount, count } = charge;
        const typeName = getSettlementChargeTypeName(type);
        const isCost = !isRevenue(charge);

        (isCost ? costs : revenue).push({
            id: [SettlementEntrySource.Charges, type, method, providerInvoiceId].join('-'),
            name: method
                ? typeName + ' · ' + PaymentMethodHelper.getNameCapitalized(method)
                : typeName,
            description: getChargedBy(type, { provider: settlement.provider, platformName }),
            invoiceName: providerInvoiceId ? getSettlementInvoiceName(providerInvoiceId) : null,
            count,
            price: isCost ? -amount : amount,
            isCost,
            source: SettlementEntrySource.Charges,
            group: charge,
            filter: { type, method, providerInvoiceId },
        });
    }

    for (const group of settlement.applicationFees) {
        const { type, state, amount, count } = group;
        const isService = type === ApplicationFeeType.Service;

        revenue.push({
            id: [SettlementEntrySource.ApplicationFees, type, state].join('-'),
            name: isService
                ? $t('Servicekosten van verenigingen')
                : $t('Transactiekosten van verenigingen'),
            description: getApplicationFeeStateName(state),
            invoiceName: null,
            count,
            price: amount,
            isCost: false,
            source: SettlementEntrySource.ApplicationFees,
            group,
            filter: { $and: [{ type }, getApplicationFeeStateFilter(state)] },
        });
    }

    return {
        revenue: sortLines(revenue),
        costs: sortLines(costs),
        revenueTotal: getTotal(revenue),
        costsTotal: getTotal(costs),
    };
}

/**
 * Whether we know what is in a payout. A provider only reports that once the payout is paid out, so
 * without lines the totals are unknown instead of zero until the payout is synced.
 */
export function hasKnownContents(
    { status, syncedAt }: Settlement,
    { revenue, costs }: SettlementLines,
): boolean {
    if (revenue.length > 0 || costs.length > 0) {
        return true;
    }
    return status === SettlementStatus.Paid && syncedAt !== null;
}
